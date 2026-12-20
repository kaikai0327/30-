// 升星進化系統（Phase 1 空殼，尚未接入 UI 與存檔）。
// 規則草案（待 Gemini 數值定稿）：
//   - 材料 = 同名卡 ×N ＋ 同陣營狗糧 ×M（N、M 依目標星級查表 data/star_rules.json）
//   - 鎖定（locked: true）的卡不可當材料；出戰中、隊伍中的卡同樣保護
//   - 升星只改 stars；外觀改由 appearanceStage 旗標決定（例：1~2 星=0、3~4 星=1、5 星=2），
//     不強制每星換新圖。assetKey 組合規則：`${assetKey}_s${appearanceStage}`，缺圖時退回基礎 assetKey。
//
// 卡片實例（存檔中）：{ uid, characterId, stars, level, locked, appearanceStage }
//
// 預計回傳：
//   check(targetUid, materialUids) → { ok, reason?, required: { same, faction }, provided: {...} }
//   apply(targetUid, materialUids) → { ok, reason?, card }

export class StarUpSystem {
  /**
   * @param {{ characters: Array<object>, rules?: object }} deps
   */
  constructor({ characters, rules = null }) {
    this.byId = new Map(characters.map((c) => [c.id, c]));
    this.rules = rules;
  }

  /** 檢核材料是否合法（同名／同陣營／未鎖定）。 */
  check(targetUid, materialUids) {
    void targetUid;
    void materialUids;
    return { ok: false, reason: 'not_implemented' };
  }

  /** 執行升星（之後會回傳更新後的卡片實例）。 */
  apply(targetUid, materialUids) {
    return this.check(targetUid, materialUids);
  }

  /** 由星級推算外觀階段；規則未定前一律 0。 */
  appearanceStageFor(stars) {
    void stars;
    return 0;
  }
}
