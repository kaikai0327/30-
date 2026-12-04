---
name: ai-game-art-pipeline
description: 用 AI 生圖／生影片模型產出「真的要放進遊戲執行」的美術資源時使用：角色設定圖、動畫分鏡、道具圖示、背景、特效。說明依用途選擇流程、先設計後繪製、可直接貼上的英文提示詞模板（含版面規格）、去背與清理、色板鎖定、錨點與打包、行動裝置驗收。觸發詞：AI 生圖、AI 美術、提示詞、prompt、角色設定圖、concept sheet、分鏡、storyboard、去背、sprite 生成、Midjourney、圖像模型。
---

# AI 遊戲美術管線（AI Game Art Pipeline）

核心原則：**依「執行時的用途」選流程，而不是依模型熱度。** AI 輸出不是成品；成品＝生成圖＋清理＋錨點＋時序＋壓縮＋實機測試。

## 1. 依用途選流程

| 用途 | 流程 |
|---|---|
| 靜態道具、圖示、技能 icon | 圖像模型＋風格參考＋純色背景，去背後鎖色板 |
| 既有角色 | **先重用既有設定圖／sprite sheet**，不要重新生成（會走樣） |
| 戰鬥角色動畫 | 先關鍵幀再補間；用 2D 網格而非一長條；每個方向分開生成 |
| 走路／跑步 | 影片或 3D 動態當參考，再手動或程式整理成幀 |
| 環境循環（火焰、水流） | 影片模型 → 抽幀 → 循環接縫處理 |
| 大招演出、Boss 登場 | 全螢幕影片轉幀，但**傷害、判定、音效時間點由程式碼控制** |
| 手感（震動、粒子、停頓） | 一律用程式碼（見 `game-feel-juice`），不要畫進圖裡 |

## 2. 先設計、後繪製

把工作拆開：**圖像模型負責「設計」**（外型、關鍵姿勢、分鏡），**你負責「詮釋」**（把設計讀成畫布、色板、形狀，再依 `pixel-sprite-craft` 規則繪製或清理）。

步驟：
1. **寫美術規格**：主體一句話個性；畫布 W×H 與主體高度；視角、朝向、光源、描邊；2–3 個必須讀得出的剪影特徵；完整 hex 色板與每色用途；動畫的幀數與每幀關鍵姿勢；**禁止事項**（文字、背景場景、簡報沒有的配件）。
2. **組提示詞**（用英文，模型對英文最穩），版面規格不可省略。
3. **一次詢問使用者**：提示詞放在單一程式碼區塊，選項：(a) 使用者自己去生成後把檔案傳回；(b) 不用參考圖直接畫。若有生圖工具可加 (c) 由你生成——但不要默默直接生成。選 (a) 就等圖，不要先畫。
4. **讀參考圖成規格（PixelSpec）**：以「目標像素」為單位記下剪影框、眼睛／腰／腳的 y、色塊對應到色板、以及刻意的偏差（例如「腰帶扣 1px 在此尺寸是雜訊，刪除」）。
5. **比對迴圈**：參考圖與成品並排 → 列出 3–5 個最大差異 → 只修這些 → 再比對，直到剩下的差異都是已列出的刻意偏差。

**禁止**：把概念圖直接縮小當成像素圖、或只是換色板——結果一定是糊掉的 AI 雜訊。參考圖是比例、姿勢、色塊的指引，不是像素本身。簡報與參考圖衝突時，**簡報優先**。

## 3. 提示詞模板

角色設定圖：
```
Pixel art character concept sheet of {subject}: {one-line personality}.
{view} view, facing {facing}, light from the {light}. Low-resolution pixel art look:
the character is about {height}px tall on a {W}x{H} sprite, hard pixel edges,
no anti-aliasing, no gradients, {outline style} outline.
Palette — use only these colours: {hex list with roles}.
Layout: {n} panels in a single horizontal row, equal width, evenly spaced,
the same character at the same scale in every panel, feet on the same ground line:
{panel 1: front | panel 2: side | panel 3: back}.
Flat plain solid {#ff00ff} background, no scenery, no text, no labels, no borders, no watermark.
```

動畫分鏡（一格一幀）：
```
Pixel art animation storyboard of {subject} performing a {cycle}.
{view} view, facing {facing}, camera locked, light from the {light}.
Hard pixel edges, no anti-aliasing, {outline style} outline. Palette: {hex list}.
Layout: exactly {N} panels in a single horizontal row, equal width, identical character
size and ground line in every panel, full body and weapon inside every panel with margin.
Each panel is one frame, left to right: 1. {pose} 2. {pose} ... {N}. {pose}
Flat plain solid {#ff00ff} background, no motion lines, no text, no numbers, no borders.
```

所有 `{…}` 都要填完；留著佔位符會得到一個通用角色。非像素風（例如 Q 版向量／SVG 風格）時，把 pixel 相關描述換成 `clean flat cel-shaded chibi illustration, 2.5 heads tall, thick consistent outline` 等。

## 4. 後處理（確定性腳本，不靠模型）

1. **去背**：用洋紅 `#ff00ff` 或綠幕純色背景，先洪水填充（flood fill）去背，再只清除「幾乎等於」背景色的殘留像素，避免吃掉角色本身的粉紅。
2. **找回像素網格**：生成圖常是不規則放大，按區塊取樣回 1x。
3. **硬化 alpha**：半透明一律變 0 或 255。
4. **去雜點、合併相近色、鎖到遊戲共用色板**（跨資源一致性的關鍵）。
5. **切幀與對齊錨點**：不要盲目等寬切割；檢查每格的外框（bbox），以腳底中心對齊。
6. **聯絡表（contact sheet）**：所有幀編號排成一張圖，**親眼看過每一格**，淘汰壞幀，只重新生成壞掉的那個方向或那幾幀。
7. 清理後跑 `pixel-sprite-craft/scripts/sprite_audit.py` 做機械檢查。

不合格就重生成，不要硬救：背景有漸層、圓角卡片底、幀間沒分開、身體或武器被裁切、出現文字。

## 5. 打包與驗收

- 格式：像素圖用 PNG（無損）；大背景用 WebP；動畫預覽給透明 GIF/WebP。
- 圖集（atlas）尺寸控制在 2048×2048 以內（行動裝置安全範圍），大背景要分塊或降解析度。
- 每個資源附 metadata：尺寸、錨點、幀數、每幀毫秒、是否循環。
- **在目標裝置與實際顯示尺寸上預覽**，不是只在桌機大螢幕上看。

## 6. 版權與倫理

- 不在提示詞中指定真實品牌商標、真實店名、可辨識的真人。
- 不要求模型模仿特定在世畫師的畫風或特定商業遊戲的角色；用描述性的風格詞（chibi、cel-shaded、16-bit JRPG-like palette）代替。
- 記錄每個資源用了哪個模型與提示詞（provenance），方便日後重製與授權確認。
