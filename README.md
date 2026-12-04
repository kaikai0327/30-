# 遊戲製作與美術設計 Skills

從 GitHub 上公開的 Claude / AI agent skill 研究整理而來，改寫成繁體中文、針對**網頁遊戲（HTML5 Canvas / SVG / CSS）**與 Q 版／像素風美術。放在 `.claude/skills/`，在這個 repo 裡開 Claude Code 就會自動載入。

| Skill | 用途 | 重點 |
|---|---|---|
| [`pixel-sprite-craft`](.claude/skills/pixel-sprite-craft/SKILL.md) | 畫像素角色、道具、tileset | 簡報→剪影→色相偏移色階→單向光影→描邊→審查；附 `ramp.py`（色階產生）與 `sprite_audit.py`（色數、半透明、雜點檢查） |
| [`sprite-animation-director`](.claude/skills/sprite-animation-director/SKILL.md) | 規劃與檢查角色動畫 | 各動作幀數／毫秒表、預備與收招、錨點規則、二次動作延遲、洋蔥皮審查、Canvas 不均等時序實作 |
| [`game-feel-juice`](.claude/skills/game-feel-juice/SKILL.md) | 打擊感與手感回饋 | hit stop／震動／閃白強度表、疊加取最大值、vanilla JS 實作、粒子池、減少動態設定 |
| [`game-design-lens`](.claude/skills/game-design-lens/SKILL.md) | 評估遊戲點子與系統 | Schell 透鏡分階段提問、四元素、核心循環句型、內外在動機、MDA、數值節奏、範圍控制 |
| [`ai-game-art-pipeline`](.claude/skills/ai-game-art-pipeline/SKILL.md) | 用 AI 生圖做遊戲資源 | 依用途選流程、先設計後繪製、英文提示詞模板、去背清理、色板鎖定、打包驗收 |

## 腳本快速使用

```bash
# 從一個基準色產生 5 階色相偏移色階（暗→亮）
python3 .claude/skills/pixel-sprite-craft/scripts/ramp.py "#c04030" --steps 5

# 交付前檢查像素圖（需要 Pillow：pip install pillow）
python3 .claude/skills/pixel-sprite-craft/scripts/sprite_audit.py sprite.png --max-colors 24
```

## 研究來源（2026-12 於 GitHub 搜尋 `SKILL.md`）

以下為學習參考，本 repo 的內容為重新整理與改寫，非原文複製：

- 像素美術流程與審查：`Gamezxz/pixel-art-studio`、`with-pebbly/aseprite-ai-artist`（shade / review / concept）
- 角色動畫：`tachikomared/character-animation-creator-skill`
- AI 美術管線：`ybuild-ai/ai-game-art-pipeline-skill`
- 特效與鏡頭：`majiayu000/claude-skill-registry-data`（ta-phaser-visual-fx、ta-phaser-camera-work）
- 遊戲設計：`threeaus/schell-game-design`、`rhino-ty/game-architect`
- 引擎參考：`chongdashu/phaserjs-tinyswords`、`PlayableIntelligence/game-creator`、`pixijs/pixijs`

## 與既有 skill 的搭配

你帳號裡已有 `pixel-game-ui-and-art`、`game-text-fx`、`anime-symmetrical-armor-craft`，新 skill 內都有交叉引用：
畫角色 → `pixel-sprite-craft` + `anime-symmetrical-armor-craft`；做動畫 → `sprite-animation-director`；加打擊感 → `game-feel-juice` + `game-text-fx`。
