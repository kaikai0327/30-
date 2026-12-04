---
name: game-feel-juice
description: 為網頁遊戲（Canvas / DOM / SVG / Phaser / PixiJS）加入打擊感與手感回饋時使用：命中停頓（hit stop）、畫面震動、閃白、擊退、粒子、殘影、數字跳出、鏡頭跟隨與縮放、按鈕回饋。提供各事件的強度與毫秒對照表、可直接用的 vanilla JS 實作、疊加上限與無障礙（減少動態）規則。觸發詞：打擊感、手感、juice、game feel、震動、shake、hit stop、卡肉、閃白、擊退、粒子、鏡頭、爽度。
---

# 遊戲手感與打擊感（Game Feel / Juice）

原則：**遊戲邏輯決定「發生什麼」，回饋決定「感覺如何」**。回饋全部由程式碼確定性地產生（不要把傷害判定綁在動畫或影片上），而且要可以整體調強調弱、可以關閉。

## 1. 強度對照表（從這裡開始調）

| 事件 | hit stop | 震動 | 閃白／閃色 | 其他 |
|---|---|---|---|---|
| 普通攻擊命中 | 40–60ms | 2–3px，80–120ms | 目標白閃 1 幀（~50ms） | 擊退 4–8px、小火花 4–6 顆 |
| 暴擊／重擊 | 90–140ms | 5–8px，200–300ms | 目標白閃＋畫面淡色閃 | 大字暴擊數字、粒子 10–20 |
| 玩家受傷 | 60–100ms | 4–6px，150–250ms | 畫面邊緣紅色暈影 | 無敵時間閃爍 |
| 爆炸 | 60–120ms | 依距離衰減，200–500ms | 暖色閃 | 衝擊波圈、碎片 |
| 撿取道具 | 無 | 無 | 道具閃亮 | 縮放彈跳 1.0→1.3→1.0（150ms）、飛向 UI |
| 升級／稀有掉落 | 可做 200–400ms 慢動作 | 小 | 金色光柱 | 字效見 `game-text-fx` |
| 死亡（敵） | 50–80ms | 2–4px | 白閃後淡出 | 粒子爆散 |
| 場景轉換 | – | – | – | 淡入淡出 300–600ms |

**疊加規則**：同一幀多個命中時，hit stop 與震動取**最大值**，不要相加（否則連擊會卡死、畫面狂抖）。

## 2. Vanilla JS 核心實作

```js
const juice = { stop: 0, shake: 0, shakeDur: 0, shakeT: 0, intensity: 1, reduceMotion:
  matchMedia('(prefers-reduced-motion: reduce)').matches };

const shakeLeft = () => juice.shakeDur ? juice.shake * Math.max(0, 1 - juice.shakeT / juice.shakeDur) : 0;
function hitStop(ms) { juice.stop = Math.max(juice.stop, ms); }      // 取最大值，不相加
function shake(px, ms) {
  px *= juice.intensity;
  if (px >= shakeLeft()) { juice.shake = px; juice.shakeDur = ms; juice.shakeT = 0; } // 只有更強才覆蓋
}

let last = performance.now();
function frame(now) {
  const realDt = Math.min(now - last, 50); last = now; // 夾住 dt，切分頁回來不會暴衝
  let dt = realDt;
  if (juice.stop > 0) { juice.stop -= realDt; dt = 0; } // hit stop：邏輯暫停，但仍要繪製
  update(dt);
  let ox = 0, oy = 0;
  juice.shakeT += realDt;                               // 震動用真實時間，hit stop 期間也在抖
  if (!juice.reduceMotion && shakeLeft() > 0) {
    const k = shakeLeft();                              // 線性衰減
    ox = Math.round((Math.random() * 2 - 1) * k);                 // 像素遊戲：取整
    oy = Math.round((Math.random() * 2 - 1) * k);
  }
  ctx.setTransform(1, 0, 0, 1, ox, oy);
  render();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  renderUI();                                          // UI 不跟著震
  requestAnimationFrame(frame);
}
```

- **閃白**：在離屏 canvas 用 `globalCompositeOperation = 'source-atop'` 填白再畫回；或 SVG/DOM 用 `filter: brightness(3)` 50ms。
- **擊退**：給目標一個速度並快速衰減（`v *= 0.8` 每 16ms），比直接瞬移順。
- **數字跳出**：往上飄 + 縮放 1.4→1.0 + 最後 30% 時間淡出；暴擊字更大、顏色更暖、停留更久。
- **鏡頭跟隨**：`cam += (target - cam) * (1 - Math.pow(0.001, dt/1000))`，與幀率無關；加 deadzone 避免小移動也晃鏡頭；鏡頭座標取整。
- **Phaser** 對應：`cameras.main.shake(ms, intensity)`、`flash()`、`time.timeScale`（用完一定要還原為 1）。

## 3. 粒子

- 物件池（pool）重複使用，不要每次 `new`；上限設定（例如 300 顆），超過就不產生。
- 每顆：位置、速度、重力、壽命、起始/結束大小、顏色漸變。像素風用方形實心粒子、不用模糊。
- 命中火花方向：沿攻擊方向 ±35° 噴出，而非全向。

## 4. UI 回饋

- 按鈕：按下縮到 0.95、放開回彈到 1.0（Back easing），120ms 內完成；同時給音效。
- 數值變化：血條先瞬間扣到新值，後面再有一條「延遲白條」慢慢追上（0.3–0.5s）。
- 獲得資源：圖示從世界飛向 UI 計數器，抵達時計數器跳一下。

## 5. 反模式

- 每個小事件都震動 → 玩家頭暈，重要事件反而不突出。**保留強回饋給重要事件。**
- 回饋時間太長（淡出 > 600ms、hit stop > 200ms 常態使用）→ 拖沓。
- 忘記還原 timeScale、忘記清掉震動偏移 → UI 或物理錯位。
- UI 跟著畫面震 → 讀不到數字。
- 沒有關閉選項 → 對動暈症玩家不友善。提供「畫面震動」開關並遵守 `prefers-reduced-motion`。

## 6. 驗收

- 在真實遊戲速度下，連續觸發 10 次同一事件：會不會累積成卡頓或狂抖？
- 把所有 juice 關掉再打開對比：有明顯的「爽度」差異嗎？
- 手機上 60fps 是否維持（粒子上限、離屏 canvas 快取）？

## 相關 skill

- 既有：`pixel-game-ui-and-art`（像素 UI/HUD）、`game-text-fx`（特效字）
- 動畫中的 hold 幀：`sprite-animation-director`
