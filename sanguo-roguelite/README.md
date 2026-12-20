# 三國・割草錄（Phase 1 原型）

俯視 2.5D 三國割草肉鴿的可執行骨架。純 HTML + ES Modules，免建置、免安裝套件。

## 本機預覽

ES Modules 與 `fetch` 不能用 `file://` 開啟，需要靜態伺服器：

```bash
cd sanguo-roguelite
python3 -m http.server 8080      # 或：npx serve .
# 瀏覽器開 http://localhost:8080
```

手機測試：電腦與手機同一個 Wi‑Fi，手機開 `http://<電腦IP>:8080`。

操作：WASD／方向鍵移動，手機按住畫面拖曳為搖桿，攻擊全自動；三選一可按 1/2/3。

## 接 GPT 圖檔

**GPT 原始交付（宣紙底 PNG）→ 用匯入腳本**（需要 Pillow、numpy）：

```bash
python3 tools/import_gpt_assets.py <解壓後的資料夾> [<資料夾2> ...]
```

會自動：武將輸出 UI 立繪（`chars/portrait/`）＋去背戰鬥圖（`chars/<陣營>/`）、底圖轉 WebP，並合併進 manifest。
檔名規則：`char_<陣營>_<拼音>_idle.png`、`<陣營中文>_<武將名>.png`、`bg_<陣營>_<名稱>.png`。原始 PNG 不進 repo。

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
  characters.json        24 位武將骨架
  roles.json             五職能基礎數值與自動技能
  factions.json          陣營（羈絆欄位預留）
  enemies.json           敵兵
  stages.json            戰場、生成曲線、精英時間
  draft_cards.json       兵法／錦囊三選一詞條
src/core/
  assetLoader.js         讀 manifest、缺圖降級、載入報表
  gameLoop.js            狀態機＋固定步長主迴圈（re-export Pool）
  pool.js                物件池
  input.js               鍵盤＋觸控搖桿
src/systems/
  combatSystem.js        割草戰鬥（移動、自動攻擊、敵潮、碰撞、跳字、特效）
  draftSystem.js         三選一抽選與套用
  gachaSystem.js         抽卡（空殼／介面）
  starUpSystem.js        升星（空殼／介面）
src/ui/
  screens.js             標題、選將、三選一、結算
  assetBadge.js          左上角缺圖提示
src/main.js              組裝與狀態註冊
tools/validate_assets.mjs 缺圖清單（Node）
```

狀態機：`title → stage_select → battle ⇄ levelup_draft → result`（`result` 可回 `stage_select` 或 `title`）。

## 效能護欄

- 敵人／投射物／寶珠／跳字／特效全走物件池，上限見 `combatSystem.js` 的 `CAPS`（敵人 450）
- 空間雜湊格做碰撞；畫面外不繪製；大圖自動預縮快取；DPR 上限 2
- 寶珠滿額時合併經驗，不遺失

除錯：瀏覽器 console 輸入 `__game` 可看 `report`（缺圖報表）、`combat`、`sm`（狀態機）。
