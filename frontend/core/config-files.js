import defaults from "../config.default.json" with { type: "json" };
import {
  COMPONENT_STYLES, SPACING_RULES, RULE_CATEGORY_LABELS, checkEnabled, getGeneralConfig, getPageLayoutRules
} from "./rules.js";

export const ACTIVE_FILE = "config.json";
export const DEFAULT_FILE = "config.default.json";
const sections = ["general", "components", "spacing", "layout", "checks"];
const isRecord = value => value && typeof value === "object" && !Array.isArray(value);
const bool = value => typeof value === "boolean";
const color = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const font = value => typeof value === "string" && value.trim() && value.length <= 100;
const number = (min, max, step) => value => Number.isFinite(value) && value >= min && value <= max &&
  Math.abs(value / step - Math.round(value / step)) < 1e-7;
const size = number(1, 400, 0.5);
const points = number(0, 500, 0.5);
const oneOf = (...choices) => value => choices.includes(value);
const forKeys = (keys, test) => Object.fromEntries(keys.map(key => [key, test]));
const fields = schema => value => isRecord(value) && Object.entries(value).every(([key, field]) =>
  Object.hasOwn(schema, key) && schema[key](field));
const component = fields({
  font, sizePt: size, color, alignment: oneOf("Left", "Center", "Right", "Justify", "Inherit"),
  bold: bool, italic: bool, underline: bool, uppercase: bool
});
const spacing = fields({ lineSpacing: number(0.5, 10, 0.05), beforePt: points, afterPt: points });
const schema = {
  general: fields({
    skipFirstPagesCount: number(0, 9999, 1), defaultFont: font, defaultBodySizePt: size,
    defaultColor: color, defaultHeadingColor: color, headingSizes: fields(forKeys(Object.keys(defaults.general.headingSizes), size)),
    figureNumberMode: oneOf("sequential", "shared", "by_chapter"), imageAlignment: oneOf("Left", "Center", "Right", "Any"),
    imageBeforePt: points, imageAfterPt: points, disallowImageInHeading: bool, requireFigureCaption: bool,
    checkPageNumber: bool, pageNumberAlign: oneOf("Left", "Center", "Right"), pageNumberSizePt: size
  }),
  components: fields(forKeys(COMPONENT_STYLES.map(c => c.id), component)),
  spacing: fields(forKeys(SPACING_RULES.map(c => c.id), spacing)),
  layout: fields(forKeys(["marginLeftCm", "marginRightCm", "marginTopCm", "marginBottomCm", "headerDistanceCm",
    "footerDistanceCm", "firstLineIndentCm", "headingIndentCm", "bulletIndentCm", "bulletHangingIndentCm",
    "referenceHangingIndentCm"], number(0, 29.7, 0.01))),
  checks: fields(forKeys(Object.keys(RULE_CATEGORY_LABELS), bool))
};

// Only formatting settings cross the file boundary. Keep component overrides
// sparse so changing a default continues to affect the other components.
export function ruleSnapshot(rules) {
  const copy = {};
  for (const key of sections) {
    const value = rules[key] === undefined ? {} : rules[key];
    if (!schema[key](value)) throw new Error("Giá trị cấu hình không hợp lệ trong nhóm " + key + ".");
    copy[key] = structuredClone(value);
  }
  copy.general = getGeneralConfig(copy);
  const layout = getPageLayoutRules(copy);
  if (layout.marginLeftCm + layout.marginRightCm >= 21 || layout.marginTopCm + layout.marginBottomCm >= 29.7 ||
      layout.bulletHangingIndentCm > layout.bulletIndentCm) throw new Error("Lề hoặc thụt đầu dòng không hợp lệ.");
  if (!Object.keys(RULE_CATEGORY_LABELS).some(key => checkEnabled(key, copy))) {
    throw new Error("Cần bật ít nhất một nhóm kiểm tra.");
  }
  return copy;
}

export const defaultRules = () => ruleSnapshot(defaults);
export const encodeRules = rules => JSON.stringify({ format: defaults.format, ...ruleSnapshot(rules) }, null, 2) + "\n";

export async function readConfigFile(file) {
  if (file.size > 1024 * 1024) throw new Error("Tệp cấu hình lớn hơn 1 MB.");
  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Không đọc được JSON trong " + file.name + ".");
  }
  if (data?.format !== defaults.format || !isRecord(data.general) ||
      Object.keys(data).some(key => key !== "format" && !sections.includes(key))) {
    throw new Error(file.name + " không đúng định dạng cấu hình DocFormat.");
  }
  return ruleSnapshot(data);
}
