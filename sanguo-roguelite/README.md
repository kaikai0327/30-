# 幻想三國：獸靈錄（v0.8.0 系統擴充）

（舊名「三國・割草錄」；資料夾與存檔鍵沿用舊名，不影響既有存檔。）

三國題材「多將守線 × 割草肉鴿」。純 HTML + ES Modules，免建置、免安裝套件。

v0.8.0（零新增圖檔依賴、不動基礎平衡數值；`styles/v08.css`）：
- **編隊預設**：編隊頁 3 組「5 人守線預設」（存檔 `teamPresets[0..2]`），一鍵儲存／切換；即時顯示五職能覆蓋（猛將／虎衛／謀士／奇佐／醫官，`職能 N/5`）與陣營羈絆。
- **戰況統計**（`src/ui/runReport.js`）：傷害／治療／承傷占比長條圖（純 CSS），列出本局兵法與錦囊；出現在暫停面板（Space）與結算頁（「檢視本局傷害報告」展開數值）。戰鬥只多記 `healDone`／`dmgTaken` 統計，判定不變。
- **一鍵重試同關卡**：結算頁按鈕或 R 鍵，同關卡、同隊伍直接重開（狀態機新增 `result → battle`）。
- **快捷鍵**：1～5 放招、Space（或 P）暫停／繼續、S（或 F）倍速、A 自動放招、M 靜音；十連揭示 Space／Enter 略過；彈窗一律 Esc 關閉，彈窗開啟時其他按鍵不會穿透到底下畫面。
- **圖鑑**：收集進度條「已解鎖 X/48」＋12／24／36／48 里程碑、陣營頁籤（全部／蜀／魏／吳／群）。武將詳情新增「獸靈錄」欄位（物種／階級／小傳／專屬台詞／立繪），內容填在 `data/lore.json` 即顯示，未填顯示「待補」，不影響戰鬥。
- **任務與成就**（`src/systems/questSystem.js`、`src/ui/questPanel.js`、`data/quests.json`）：每日（招募、出征、擊破、掛機領取；本地時間 0 點重置）與成就（累計擊破、升星、通關、圖鑑收集）；獎勵玉璽／銅幣／經驗，寫入存檔 `quests`。主城右上與底欄入口，有可領取時才顯示紅點與數量；一鍵領取。
- **掛機收益**：依已通關關數加成（每關 +10%，上限 +50%，`progression.json idle.progressBonus*`），12 小時上限不變；面板顯示每小時收益與「距收益滿倉」倒數。
- **存檔匯出／匯入**（設定面板）：匯出 `SGR2:` 開頭的 Base64 代碼（可複製）；匯入接受代碼或 JSON，先做格式校驗（版本、卡片、星數、貨幣），再跳確認視窗顯示摘要；確認後先把目前存檔備份到 `sanguo_roguelite_save_backup` 再覆蓋。
- **響應式**：390×844 直式、844×390 橫式、1280×720 桌機全畫面無水平溢出；觸控裝置按鈕最小 44px。

v0.7.1（零新增圖檔依賴；`styles/fonts_brand.css`＋`styles/v071.css`）：
- **獨立國風字體**（自託管 woff2 子集，共約 1MB，SIL OFL）：標題／按鈕／分頁／印章＝霞鶩文楷 TC Bold（`SG Title`）；內文與數值＝思源宋體 TC 400／700（`SG Serif`，數值等寬）；小標籤與提示＝jf 粉圓（`SG Round`）。先找本機已安裝字型，沒有才讀 `styles/fonts/`；載入失敗退回系統楷體／明體。`tools/build_fonts.py` 依遊戲用字重新產生。
- **去工程化**：「上陣」＝斜蓋朱印、「鎖」＝圓形墨印；分頁改卷軸樣式（兩端木軸＋金線）；「素材齊全 N/N」徽章預設隱藏，改為設定面板的開發者開關（`settings.devBadge`），版本列也顯示素材狀態。
- **升星雙欄緊湊配置**：左側立繪與戰力；右側上方＝星級、升星後屬性預覽、材料進度條、保護提示；中段＝候選卡縮圖托盤（點選加入／移出，鎖定／上陣中的卡點了會提示解除方式）；底部固定＝消耗預覽＋「自動選材」＋升星鍵。手動選材時 `starUp.check/apply` 帶 `materialUids`。
- **收斂寬度**：招募紀錄／卡池詳情 760px、設定面板 420px；空狀態改為置中卷軸提示框。戰鬥只換字體與外框，數值與判定不變。

v0.7.0（零新增圖檔依賴；樣式在 `styles/v07.css`）：
- **音效**（`src/audio/sfxEngine.js`）：Web Audio 即時合成五聲音階音效，不載入任何音檔——普攻、命中、五職能技能、升級、抽卡（依稀有度）、升星、勝／敗、UI。同類音效節流、同時發聲上限 24。瀏覽器沒有 Web Audio 時靜默降級。
- **設定面板**（主城右上齒輪）：音量、靜音、桌機左側直排武將列（預設關閉，不影響既有版面）；寫入存檔 `settings.volume / muted / sideHud`，並顯示版本與離線狀態。
- **共鳴入戰鬥**：`progression.json resonance.applyToCombat=true`，出戰武將等級取 max(自身, 共鳴等級)，存檔等級不變；詳情頁顯示提示。
- **升星明細**：每項材料需求列出候選卡與狀態（將使用／備品／鎖定／上陣中）及解鎖提示。
- **招募**：十連蓋牌逐張翻開（SSR 以上停頓較久）、略過鍵（空白／Enter）；歷史紀錄依稀有度與卡池篩選；卡池詳情顯示 7 天輪替、各池保底進度、輪替返還（refunds）紀錄。
- **五系統資料契約**（`data/gear_contract.json`）：裝備／命格／絕技／聖獸／錦衣的存檔欄位、解鎖條件、欄位說明，詳情頁分頁顯示。
- **PWA**：`manifest.webmanifest`、`sw.js`（素材 cache-first、程式與資料 network-first）、`precache.json`（`tools/build_sw.py` 依檔案雜湊產生版本號）；新版本下載後顯示「重新整理」提示列。

v0.6.1 依 Gemini「非戰鬥乾淨卡牌感與戰鬥特效分層」指令包（`styles/v061.css`）：
- **非戰鬥去常駐特效**：主城站位移除發光光圈（改平面陣色地影＋1.2% 呼吸縮放）；卡片稀有度只換框色、不加外發光。
- **統一卡牌元件 `.tc`**（編隊、招募結果、武將總覽／圖鑑、詳情大圖）：陣營色框＋內金線、左上稀有度、左下職能圖示、右上「上陣」朱印、底部星數列（`starRow`）。
- **戰鬥分層**：待機只畫人偶＋腳圈＋血條＋主帥旗（移除羈絆光環脈動）；投射物與技能特效集中在獨立 VFX 層（`_drawVfxLayer`，`combat.layers.vfx` 可單獨關閉）。普攻前探 6px、放招前探 16px→回位（`heroLunge`），受擊閃白改為角色像素提亮（`_flashSprite`）。
- 立繪本身畫進去的光效無法由程式移除，需 GPT 交「去特效乾淨版」（見報告）。

v0.6.0 依 Gemini「國風按鈕美術設計與介面去工程化」指令包（樣式集中在 `styles/v06.css`）：
- **統一按鈕元件**：`.btn--primary`（出征／開始挑戰／再戰）＝`btn_primary_jade` 翠玉底板＋白字金邊陰影；`.btn--action`（招募／單抽／十連／升星／升級／收取）＝`btn_action_gold` 琥珀金底板＋濃墨字；`.btn`／`.btn--ghost`（返回／取消）＝`btn_secondary_paper` 宣紙底板。底板用 `border-image` 九宮格拉伸，兩端雕花不變形。
- **缺圖回退**：`applyUiArt()` 依 manifest `ui` 類別逐張在 `<html>` 掛 `ui-<key>` 開關與 `--ui-<key>` 絕對網址；缺哪張就由國風漸層＋切角＋金線接手，不會出現白底圓角方框。互動：hover 微亮放大、按下 scale(0.94)、停用去飽和。
- **分頁／篩選／關卡卡片**：宣紙切角＋金線，選中翠玉；職能篩選與編隊武將卡角標改用 5 個職能圖示（`icon_role_*`）。
- **戰鬥 HUD**：倍速／自動／暫停／靜音 改為獨立圖示徽章（開＝發光、關＝暗灰，下方小字 x2／自動／暫停／音效）；新增暫停（P／空白鍵）與靜音偏好（存檔 `settings.muted`，目前尚無音效模組，先存偏好）。武將頭像受擊紅光閃爍、回血綠字「+N」。
- **手機橫放**：武將列改左側直排（`HUD_RESERVE_SIDE`，戰場往右讓 96px），徽章在右側，不遮中央交火區。
- **三選一**：下方新增「已選兵法／錦囊」槽位列（目前層數，本次選項可升層者高亮）；手機橫放整塊壓進畫面（舊版溢出）。
- 匯入腳本支援 `btn_*.png`（→ `assets/ui/`，寬 640）與 `icon_(speed_toggle|auto_cast|pause|audio|role_*)`（128×128）。素材 138/138。

v0.5.0 依 Gemini「主城大廳、副本矩陣與養成系統分頁」指令包：
- **主城大廳**（取代舊標題頁）：左上主公頭像／等級／總戰力（依目前編隊即時計算）／稱號欄；中央上陣武將＋陣營光圈；右側「開始挑戰」大卡（目前關卡＋最佳紀錄）與招募、歷練快捷卡；左側與底部導覽。已開放：武將、招募、圖鑑、掛機收益、編隊、升星；排行榜／好友／信件／幫會／坊市／家園為「即將開放」。導覽設定在 `data/lobby.json`。
- **副本矩陣**：左側分頁 歷練（開放）／演武／秘境（預留）；右側斜切國風海報，文字與獎勵圖示（玉／銅／經）全部由前端疊上。設定在 `data/modes.json`（每張卡的關卡、難度、勝敗獎勵）。
- **武將總覽／詳情**：分頁 武將／圖鑑／隊伍預設＊／快捷升星／遣散＊，職能篩選；詳情頁 屬性、3 技能欄、升級（銅幣）、重置（返還 80%）、升星（沿用鎖定保護），裝備／命格／絕技／聖獸／錦衣為預留分頁，存檔卡片已有對應空欄位。
- **養成**（`src/systems/progressionSystem.js`，數值在 `data/progression.json`）：武將等級（每級 +4%，上限 20+10×星數）、戰力、武將共鳴（帳號前 5 高等級武將中的最低等級，純函式，目前只顯示不入戰鬥）、掛機收益、主公經驗。
- **存檔 v2**：補銅幣、主公、掛機、各關紀錄、隊伍預設；v1 存檔自動升級、舊資料不動。

v0.3.0 依 Gemini 指令包重構：
- **左守右攻**：3～5 名武將（含 1 名主帥）固定站在左側 20～35%，面向右方自動攻擊；最左側防線有總血量，敵潮從右側推進。防線歸零即敗北，撐過時限或擊破敵軍主將即勝利。
- **48 位武將**：四陣營各 12 位，圖全部到齊（素材 126/126）。第 1 批 32 位（`unlockPhase: 1`）＋第 2 批 16 位（`unlockPhase: 2`，v0.5.1 依 Gemini 最終補圖指令定名）；卡池開放批次由 `gacha_pools.json` 的 `currentPhase` 控制（目前 2＝全開）。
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
| 介面按鈕／圖示 | `assets/ui/` | `btn_*` 橫式底板（寬 640，主體在中央約 75% 高）；`icon_*` 透明底 128×128 |

## 結構

```
index.html               入口
styles/main.css          國風彩墨樣式
styles/v05.css           v0.5 主城／副本海報／武將大廳（含手機直橫式）
styles/v06.css           v0.6 國風按鈕元件、分頁、戰鬥徽章、橫放左側武將列、三選一槽位
styles/v061.css          v0.6.1 統一卡牌元件、主城去光圈
styles/fonts_brand.css   v0.7.1 國風字體堆疊、印章／卷軸樣式、素材徽章開關
styles/v071.css          v0.7.1 升星緊湊配置、招募／設定收斂寬度
styles/fonts/            v0.7.1 自託管字型子集（woff2）與 OFL 授權檔
styles/v08.css           v0.8 任務、編隊預設、戰況統計、圖鑑進度、獸靈錄、存檔匯入匯出、觸控 44px
styles/v07.css           v0.7 設定面板、招募揭示／歷史／詳情、升星明細、契約分頁、更新提示列
manifest.webmanifest     v0.7 PWA 安裝資訊（icons/app.svg）
sw.js / precache.json    v0.7 Service Worker 與預快取清單（build_sw.py 產生）
assets/manifest.json     資產登記＋fallback 設定（顏色、尺寸、錨點）
data/                    純資料（可整表替換，不必改程式）
  characters.json        48 位武將（第 1 批 32＋第 2 批 16）、稀有度倍率、unlockPhase
  roles.json             五職能數值與由左向右的自動技能
  factions.json          陣營
  bonds.json             陣營羈絆（2/3/4 同）與光環
  battle.json            戰場尺寸、防線、陣型、隊伍人數
  enemies.json           敵兵與敵軍主將
  stages.json            戰場、生成曲線、精英與主將時間、防線血量
  draft_cards.json       兵法／錦囊三選一（守線版）
  gacha_pools.json       招募機率、保底、輪替活動池、新手贈送
  star_rules.json        升星材料表
  progression.json       v0.5 養成數值（等級、戰力、掛機、共鳴、新手銅幣）
  modes.json             v0.5 副本矩陣（分頁、海報、勝敗獎勵）
  lobby.json             v0.5 主城導覽（開放／即將開放）
  quests.json            v0.8 每日任務與成就（條件、獎勵）
  lore.json              v0.8 獸靈錄文字欄位（48 位，待填）
  gear_contract.json     v0.7 裝備／命格／絕技／聖獸／錦衣資料契約
src/core/
  assetLoader.js         讀 manifest、缺圖降級、載入報表
  gameLoop.js            狀態機＋固定步長主迴圈（re-export Pool）
  pool.js                物件池
  saveStore.js           存檔（localStorage＋雲端介面）
  pwa.js                 v0.7 Service Worker 註冊與版本更新
src/audio/
  sfxEngine.js           v0.7 Web Audio 合成音效
src/systems/
  combatSystem.js        左守右攻戰鬥（陣型、防線、敵潮、攔截、技能、倍速、自動放招）
  bondSystem.js          羈絆計算、武將數值（稀有度×星級×主帥）
  draftSystem.js         三選一抽選與套用
  gachaSystem.js         招募（機率、保底、輪替）
  starUpSystem.js        升星（材料檢核、鎖定／上陣保護）
  progressionSystem.js   v0.5 等級／戰力／共鳴／掛機／主公經驗（v0.8 掛機進度加成）
  questSystem.js         v0.8 任務與成就（每日重置、追蹤、領取）
src/ui/
  screens.js             編隊、招募、三選一、結算（舊標題／武將頁保留未用）
  lobby.js               v0.5 主城大廳
  modeSelect.js          v0.5 副本矩陣（斜切海報）
  heroHall.js            v0.5 武將總覽／圖鑑／快捷升星／詳情
  dom.js                 共用 DOM 小工具、toast、獎勵圖示
  settingsPanel.js       v0.7 設定面板（v0.8 存檔匯出／匯入）
  questPanel.js          v0.8 任務與成就面板
  runReport.js           v0.8 傷害／治療／承傷占比長條圖與 Build 清單
  battleHud.js           戰鬥底部武將列＋倍速／自動放招面板
  assetBadge.js          缺圖提示（主城／副本／武將大廳時移到右下角）
src/main.js              組裝與狀態註冊
tools/validate_assets.mjs 缺圖清單（Node）
tools/import_gpt_assets.py GPT 原圖匯入（去背、轉 WebP、合併 manifest）
tools/build_fonts.py     v0.7.1 依遊戲用字產生字型子集
tools/build_sw.py        v0.7 產生 precache.json 與 sw.js 版本
tools/pack_release.py    打包（單檔 ≤ 30MB，超過自動分割 part1～3）
tools/tests/             v3_acceptance（52 項）、v05_acceptance（59 項）、v06_acceptance（27 項）、v061_acceptance（16 項）、v07_acceptance（39 項）、v071_acceptance（27 項）、v08_acceptance（40 項）、balance_sim
```

狀態機：`title（主城）→ modes（副本）→ battle ⇄ levelup_draft → result → title／modes／formation／battle（一鍵重試）`；隊伍不足 3 人時改進 `formation`；`title ⇄ gacha`、`title ⇄ roster（武將大廳）`、`title ⇄ formation`。

## 打包（單檔 30MB 上限）

```bash
python3 tools/pack_release.py          # 輸出 dist/sanguo-roguelite-v<版本>.zip
```

打包前會自動執行 `build_sw.py` 更新離線快取清單，並印出每個檔案的大小與 SHA-256。超過 30MB 時自動拆成 `part1`～`part3`（每個都是可獨立解壓的 zip，保留原始路徑），並產生 `release_index.json`（每個 part 的檔案、大小、SHA-256）。全部解壓到同一資料夾即可還原，`manifest.json` 路徑不需修改；任何單一素材本身超過上限會直接報錯。

## 效能護欄

- 敵人／投射物／跳字／特效全走物件池，上限見 `combatSystem.js` 的 `CAPS`（敵人 450）
- 空間雜湊格做碰撞；畫面外不繪製；大圖自動預縮快取；DPR 上限 2
- 戰場固定 1600×900 世界座標，依畫面等比縮放；直式手機只顯示左側 900 寬（防線＋前線），矮螢幕自動切精簡 HUD

除錯：瀏覽器 console 輸入 `__game` 可看 `report`（缺圖報表）、`combat`、`sm`（狀態機）、`store`（存檔）、`gacha`、`starUp`。清除存檔：`__game.store.reset()` 後重新整理。
