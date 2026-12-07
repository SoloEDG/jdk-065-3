// 目录数据：材料、砖厚选项、柔性连接条规格、指定支座位置、四种同外轮廓起伏方案。
import type {
  DesignInput,
  MaterialDef,
  MaterialId,
  StrapSku,
  SupportSlot,
  TileParam,
  TopoTile,
  VariantDef,
  VariantId,
} from './types';
import { clamp, rad } from '../lib/math3d';

/** 准晶图案单位圆 → 米的缩放：外接圆半径 1.15 m，雕塑总高 2.30 m、宽约 2.19 m。 */
export const SCALE_M = 1.15;
/** 轮廓中心在轮廓坐标中的位置（单位圆中心平移到 y=SCALE_M）。 */
export const CONTOUR_CENTER = { x: 0, y: SCALE_M };
/** 地面底板半边长 m。 */
export const PLATE_HALF_M = 0.11;
/** 单支座额定承载力 N（约 612 kgf）。 */
export const SUPPORT_CAPACITY_N = 6000;
/** 稳定裕度要求 m（30 mm）。 */
export const MARGIN_REQUIRED_M = 0.03;
/** 闭环角点残差告警/失败阈值 mm。 */
export const LOOP_WARN_MM = 10;
export const LOOP_FAIL_MM = 25;
/** 碰撞穿透阈值 mm。 */
export const COLLISION_EPS_MM = 2;
/** 连接条在砖面上的锚固边距 m。 */
export const STRAP_SETBACK_M = 0.04;
/** 砖缝单侧内缩量 m（相邻砖间约 2× 内缩 = 4.4mm 安装缝）。 */
export const JOINT_INSET_M = 0.0022;

export const MATERIALS: MaterialDef[] = [
  { id: 'ceramic', name: '陶质饰面板', density: 2100, note: '烧结陶板，中等自重' },
  { id: 'stone', name: '天然石材板', density: 2700, note: '花岗岩/砂岩，自重最大' },
  { id: 'metal', name: '铝复合板', density: 1600, note: '轻质金属复合，便于高空装配' },
];

export const THICKNESS_OPTIONS_MM = [16, 24, 32, 45, 60];

export const STRAP_CATALOG: StrapSku[] = [
  { id: 'ST-120', name: '柔性连接条 · 120', lengthMm: 120, maxFoldDeg: 18, widthMm: 30 },
  { id: 'ST-200', name: '柔性连接条 · 200', lengthMm: 200, maxFoldDeg: 28, widthMm: 40 },
  { id: 'ST-300', name: '柔性连接条 · 300', lengthMm: 300, maxFoldDeg: 40, widthMm: 50 },
  { id: 'ST-450', name: '柔性连接条 · 450', lengthMm: 450, maxFoldDeg: 55, widthMm: 60 },
];

export const strapById = (id: string): StrapSku | undefined => STRAP_CATALOG.find((s) => s.id === id);

/**
 * 六个只能使用的地面支座位置（3 前 3 后），锚固点在构建拓扑后解析到最接近的底边。
 * 另设三个高位临时支撑位置。
 */
export const SUPPORT_SLOT_DEFS: SupportSlot[] = [
  { id: 'S1', name: '左前永久支座', role: 'permanent', x: -0.46, z: 0.24, plateHalf: PLATE_HALF_M, capacityN: SUPPORT_CAPACITY_N, target: { x: -0.46, y: 0.1 } },
  { id: 'S2', name: '中前永久支座', role: 'permanent', x: 0, z: 0.27, plateHalf: PLATE_HALF_M, capacityN: SUPPORT_CAPACITY_N, target: { x: 0, y: 0.02 } },
  { id: 'S3', name: '右前永久支座', role: 'permanent', x: 0.46, z: 0.24, plateHalf: PLATE_HALF_M, capacityN: SUPPORT_CAPACITY_N, target: { x: 0.46, y: 0.1 } },
  { id: 'S4', name: '左后永久支座', role: 'permanent', x: -0.46, z: -0.24, plateHalf: PLATE_HALF_M, capacityN: SUPPORT_CAPACITY_N, target: { x: -0.46, y: 0.1 } },
  { id: 'S5', name: '中后永久支座', role: 'permanent', x: 0, z: -0.27, plateHalf: PLATE_HALF_M, capacityN: SUPPORT_CAPACITY_N, target: { x: 0, y: 0.02 } },
  { id: 'S6', name: '右后永久支座', role: 'permanent', x: 0.46, z: -0.24, plateHalf: PLATE_HALF_M, capacityN: SUPPORT_CAPACITY_N, target: { x: 0.46, y: 0.1 } },
  { id: 'T1', name: '左肩外侧临时撑', role: 'temp', x: -1.35, z: 0.52, plateHalf: 0.09, capacityN: 4000, target: { x: -1.094, y: 1.05 } },
  { id: 'T2', name: '右肩外侧临时撑', role: 'temp', x: 1.35, z: 0.52, plateHalf: 0.09, capacityN: 4000, target: { x: 1.094, y: 1.05 } },
  { id: 'T3', name: '冠前临时塔撑', role: 'temp', x: 0, z: 0.62, plateHalf: 0.1, capacityN: 5000, target: { x: 0, y: 2.28 } },
];

export const SUPPORT_PRESETS: Array<{ id: string; name: string; slots: string[]; note: string }> = [
  { id: 'four', name: '四角支座', slots: ['S1', 'S3', 'S4', 'S6'], note: '前后左右展开，默认稳健方案' },
  { id: 'pair-center', name: '中置前后双座', slots: ['S2', 'S5'], note: '沿深度方向一条支撑线' },
  { id: 'triangle', name: '三点支座', slots: ['S1', 'S3', 'S5'], note: '左前/右前/中后' },
  { id: 'single-front', name: '仅中前单座', slots: ['S2'], note: '最严苛：用于复核越边倾覆' },
  { id: 'six', name: '六座全装', slots: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'], note: '承载冗余最高' },
];

export const VARIANTS: VariantDef[] = [
  {
    id: 'gentle',
    name: 'A · 平伏浅起伏',
    short: '平伏',
    desc: '约 40mm 级平滑浅浮雕，割面跟随缓波、坡度 2–7°，砖环近闭合；默认即可装成。',
    ampMm: 40,
    thickness: { slender: 22, broad: 28 },
    upperThickBonusMm: 0,
  },
  {
    id: 'wave',
    name: 'B · 波浪缓起伏',
    short: '波浪',
    desc: '约 70mm 波浪场叠加角向调制，坡度 3–15°，逐砖安装偏差较大；部分环圈需修坡或换 200/300 条。',
    ampMm: 70,
    thickness: { slender: 28, broad: 36 },
    upperThickBonusMm: 4,
  },
  {
    id: 'facet',
    name: 'C · 棱面晶簇',
    short: '棱面',
    desc: '按径向朝向逐砖独立倾斜 5–20° 的晶簇棱面，绕环残差可达 200mm 级，必须改砖面坡度或换长连接条。',
    ampMm: 120,
    thickness: { slender: 36, broad: 45 },
    upperThickBonusMm: 8,
  },
  {
    id: 'flatten',
    name: 'D · 压平复核',
    short: '压平',
    desc: '缝全部压平到 ≤1.6°，但上部砖加厚；用于核对压平后上重心越过最后支撑边（配 S2 单座即复现倾覆）。',
    ampMm: 4,
    thickness: { slender: 24, broad: 32 },
    upperThickBonusMm: 20,
  },
];

export const variantById = (id: VariantId): VariantDef => VARIANTS.find((v) => v.id === id) ?? VARIANTS[0];

export const DEFAULT_INPUT: DesignInput = {
  generation: 2,
  variantId: 'gentle',
  reliefScale: 1,
  materialId: 'ceramic',
  overrides: {},
  strapAssign: {},
  strapPolicy: 'auto',
  fixedSkuId: 'ST-200',
  supportIds: ['S1', 'S3', 'S4', 'S6'],
  tempIds: ['T1', 'T2', 'T3'],
};

/** 轮廓归一化半径与方位角（相对轮廓中心）。 */
export function polarAt(p: { x: number; y: number }): { r: number; u: number; theta: number } {
  const dx = p.x - CONTOUR_CENTER.x;
  const dy = p.y - CONTOUR_CENTER.y;
  const r = Math.hypot(dx, dy);
  return { r, u: clamp(r / SCALE_M, 0, 1.2), theta: Math.atan2(dy, dx) };
}

/**
 * 起伏高度场 H(x,y)（米，+Z 为前方）。所有方案都保持同一条外轮廓与同一套砖多边形，
 * 只改变每砖的厚度与安装面坡度参数。场本身取低频平滑函数，使“跟随场的割面砖”能近闭合；
 * 强不闭合来自棱面方案的逐砖独立倾斜与各方案的独立安装偏差。
 */
export function reliefHeight(variant: VariantId, scale: number, p: { x: number; y: number }): number {
  const { u, theta } = polarAt(p);
  const k = scale;
  if (variant === 'gentle') {
    // 约 ±40mm 的平滑浅起伏：径向缓波 + 四重弱调制，坡度多在 2–7°。
    const h = 0.038 * (0.66 * Math.sin(1.8 * Math.PI * u + 0.5) + 0.34 * Math.cos(4 * theta) * u);
    return h * k;
  }
  if (variant === 'wave') {
    // 约 ±70mm 的波浪：径向波主导，三重角向调制扰动波峰。
    const h = 0.062 * Math.sin(1.35 * Math.PI * u + 0.55 * Math.cos(3 * theta));
    return h * k;
  }
  if (variant === 'facet') {
    // 十重瓣状高度 + 径向抬升，配合逐砖径向独立倾斜形成强烈棱面
    const h = 0.12 * u * Math.cos(10 * theta) + 0.05 * u * u;
    return h * k;
  }
  // flatten：几乎完全压平，仅留 4mm 工艺起伏
  return 0.004 * Math.cos(10 * theta) * u * k;
}

/** 数值梯度（米/米），用于把高度场转为每砖安装坡度与坡向。 */
export function reliefGradient(variant: VariantId, scale: number, p: { x: number; y: number }): { gx: number; gy: number } {
  const e = 0.004; // 4mm 步长
  const hx1 = reliefHeight(variant, scale, { x: p.x + e, y: p.y });
  const hx0 = reliefHeight(variant, scale, { x: p.x - e, y: p.y });
  const hy1 = reliefHeight(variant, scale, { x: p.x, y: p.y + e });
  const hy0 = reliefHeight(variant, scale, { x: p.x, y: p.y - e });
  return { gx: (hx1 - hx0) / (2 * e), gy: (hy1 - hy0) / (2 * e) };
}

/** 确定性伪随机（同一砖 id 在任何环境下得到相同偏差）。 */
function hash01(s: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/** 高度场在砖三角三个角点上的割面：返回梯度与割面在砖心处的 z（米）。 */
function secantPlane(tile: TopoTile, variant: VariantId, scale: number): { gx: number; gy: number; centroidZ: number } {
  const [a, b, c] = tile.poly;
  const h0 = reliefHeight(variant, scale, a);
  const h1 = reliefHeight(variant, scale, b);
  const h2 = reliefHeight(variant, scale, c);
  const x1 = b.x - a.x;
  const y1 = b.y - a.y;
  const x2 = c.x - a.x;
  const y2 = c.y - a.y;
  const d1 = h1 - h0;
  const d2 = h2 - h0;
  const det = x1 * y2 - y1 * x2 || 1e-9;
  const gx = (d1 * y2 - d2 * y1) / det;
  const gy = (x1 * d2 - x2 * d1) / det;
  return { gx, gy, centroidZ: (h0 + h1 + h2) / 3 };
}

/** 各方案每砖独立安装偏差（度）：越小越接近连续面、环圈越容易闭合。 */
const INDEPENDENCE_JITTER_DEG: Record<VariantId, number> = {
  gentle: 0.45,
  wave: 3.2,
  facet: 0,
  flatten: 0.5,
};

/** 由方案 + 砖拓扑生成该砖的基础参数，再叠加人工覆盖。 */
export function resolveTileParam(tile: TopoTile, input: DesignInput): TileParam {
  const v = variantById(input.variantId);
  let gx: number;
  let gy: number;
  let slopeDeg: number;
  let dirDeg: number;
  let depthBaseMm: number | undefined;

  if (input.variantId === 'facet') {
    // 棱面方案：每块砖按自身相对轮廓中心的径向独立倾斜（非连续面），制造真实闭环错位。
    const { u, theta } = polarAt(tile.centroid);
    const r1 = hash01(tile.id, 7);
    slopeDeg = clamp(10 + 8 * u + (r1 - 0.5) * 3, 5, 20);
    dirDeg = ((theta * 180) / Math.PI + 360) % 360;
    const s = Math.tan(rad(slopeDeg));
    gx = s * Math.cos(rad(dirDeg));
    gy = s * Math.sin(rad(dirDeg));
  } else {
    const sec = secantPlane(tile, input.variantId, input.reliefScale);
    gx = sec.gx;
    gy = sec.gy;
    const jd = INDEPENDENCE_JITTER_DEG[input.variantId];
    if (jd > 0) {
      const r1 = hash01(tile.id, 1);
      const r2 = hash01(tile.id, 2);
      const mag = Math.tan(rad(jd * (0.35 + 1.3 * r1)));
      const jdir = r2 * Math.PI * 2;
      gx += mag * Math.cos(jdir);
      gy += mag * Math.sin(jdir);
    }
    slopeDeg = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
    dirDeg = (Math.atan2(gy, gx) * 180) / Math.PI;
    if (dirDeg < 0) dirDeg += 360;
    if (input.variantId === 'gentle') slopeDeg = clamp(slopeDeg, 0.8, 7.5);
    if (input.variantId === 'wave') slopeDeg = clamp(slopeDeg, 3, 15);
    if (input.variantId === 'flatten') slopeDeg = clamp(slopeDeg, 0.2, 1.6);
    // 以割面在砖心的高度为深度基准，保证无扰动时三个角点精确落在同一起伏面上。
    depthBaseMm = sec.centroidZ * 1000;
  }

  const depthMm = depthBaseMm ?? reliefHeight(input.variantId, input.reliefScale, tile.centroid) * 1000;
  const ringU = polarAt(tile.centroid).u;
  const thicknessMm = v.thickness[tile.kind] + Math.round(v.upperThickBonusMm * clamp((tile.centroid.y - 0.9) / 1.35, 0, 1));

  const base: TileParam = {
    thicknessMm: Math.round(thicknessMm),
    slopeDeg: Math.round(slopeDeg * 10) / 10,
    slopeDirDeg: Math.round(dirDeg),
    depthMm: Math.round(depthMm * 10) / 10,
  };
  const ov = input.overrides[tile.id];
  return ov ? { ...base, ...ov } : base;
}

export function materialOf(id: MaterialId): MaterialDef {
  return MATERIALS.find((m) => m.id === id) ?? MATERIALS[0];
}

/** 坡度（度）转平面系数。 */
export function slopeCoefficients(param: TileParam): { gx: number; gy: number; slopeRad: number } {
  const s = rad(param.slopeDeg);
  const d = rad(param.slopeDirDeg);
  const tan = Math.tan(s);
  return { gx: tan * Math.cos(d), gy: tan * Math.sin(d), slopeRad: s };
}
