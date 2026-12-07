// 雕塑装配工作台的领域模型类型。
import type { Kind } from '../../shared/document';
import type { P2, V3, Poly } from '../lib/math3d';

export type { Kind };

/** 一块砖在最终方案中的可调参数（单位：mm / 度）。 */
export interface TileParam {
  /** 砖厚（沿砖面法线），mm */
  thicknessMm: number;
  /** 安装面坡度：砖面与轮廓平面（墙平面）的夹角，度 */
  slopeDeg: number;
  /** 坡向方位角：轮廓平面内 0°=+X（右），90°=+Y（上），度 */
  slopeDirDeg: number;
  /** 砖心处装饰面相对轮廓平面的法向起伏深度，mm（+Z 为向观众/前方） */
  depthMm: number;
}

export type VariantId = 'gentle' | 'wave' | 'facet' | 'flatten';

export interface VariantDef {
  id: VariantId;
  name: string;
  short: string;
  desc: string;
  /** 起伏场振幅基准 mm */
  ampMm: number;
  thickness: Record<Kind, number>;
  /** 是否在上部砖加厚（压平复核方案用于制造上重心偏移） */
  upperThickBonusMm: number;
}

export type MaterialId = 'ceramic' | 'stone' | 'metal';
export interface MaterialDef {
  id: MaterialId;
  name: string;
  density: number; // kg/m³
  note: string;
}

export interface StrapSku {
  id: string;
  name: string;
  /** 两端连接点之间的最大有效跨度 mm */
  lengthMm: number;
  /** 允许的最大接缝折角（面间角），度 */
  maxFoldDeg: number;
  widthMm: number;
  price?: number;
}

export type SlotRole = 'permanent' | 'temp';

/** 地面支座/临时支撑的指定位置（不可新增到表外）。 */
export interface SupportSlot {
  id: string;
  name: string;
  role: SlotRole;
  /** 地面脚垫中心 X（m） */
  x: number;
  /** 地面脚垫中心 Z（m，+Z 为前） */
  z: number;
  /** 方形底板半边长（m） */
  plateHalf: number;
  /** 单支座额定承载力 N */
  capacityN: number;
  /** 指定的锚固轮廓点（轮廓坐标 XY，m），构建时解析到边界边 */
  target: P2;
  anchorEdgeId?: string;
  anchorTileId?: string;
  /** 解析后的锚固点（轮廓坐标） */
  anchorPt?: P2;
}

/** 拓扑层：缩放后的准晶三角砖（尚未赋姿态）。 */
export interface TopoTile {
  id: string;
  kind: Kind;
  poly: [P2, P2, P2];
  centroid: P2;
  area: number; // m²
}

export interface TopoEdge {
  id: string;
  key: string;
  a: P2;
  b: P2;
  length: number;
  tileIds: [string, string?];
  boundary: boolean;
}

/** 姿态层：带真实安装角与厚度的砖体。 */
export interface ScTile extends TopoTile {
  param: TileParam;
  plane: { gx: number; gy: number; c: number }; // z = gx*x + gy*y + c
  normal: V3; // 装饰面法向（朝 +Z 一侧）
  front: V3[]; // 原始砖多边形姿态顶点（分析/闭环用）
  back: V3[];
  bodyFront: V3[]; // 砖缝内缩后的可见装饰面顶点（渲染/碰撞用）
  bodyBack: V3[];
  com: V3; // 质心（世界坐标，m）
  massKg: number;
  body: Poly;
  manual: boolean; // 是否含人工覆盖参数
}

export interface Seam {
  id: string;
  a: string;
  b: string;
  edgeId: string;
  p0: P2;
  p1: P2;
  lengthMm: number;
  mid: P2;
  /** 两砖面平面夹角（折角），度 */
  foldDeg: number;
  /** 现场安装二面角 = 180 - foldDeg，度 */
  dihedralDeg: number;
  /** 共用角点的最大 3D 错位 mm */
  mismatchMm: number;
  /** 连接条两端锚固点 3D */
  attachA: V3;
  attachB: V3;
  spanMm: number;
  reqLengthMm: number;
  skuId: string;
  strapLengthMm: number;
  strapMaxFoldDeg: number;
  strapWidthMm: number;
  utilLength: number;
  utilFold: number;
  ok: boolean;
  reasons: string[];
}

export type LoopStatus = 'ok' | 'warn' | 'fail';
export interface LoopReport {
  id: string;
  vertex: P2;
  tileIds: string[];
  seamIds: string[];
  residualMm: number;
  angleDeficitDeg: number;
  status: LoopStatus;
  worstSeamId: string | null;
  deviatorTileId: string | null;
}

export type CollisionKind = 'tile' | 'support';
export interface CollisionPair {
  kind: CollisionKind;
  a: string;
  b: string;
  depthMm: number;
  axis: V3;
}

export interface Reaction {
  slotId: string;
  name: string;
  x: number;
  z: number;
  reactionN: number;
  capacityN: number;
  util: number;
  uplift: boolean;
}

export type StabilityStatus = 'stable' | 'caution' | 'tip' | 'unsupported';
export interface PivotEdge {
  a: P2; // XZ
  b: P2;
  signedMarginMm: number; // 负 = 已越边
}

export interface StabilityReport {
  status: StabilityStatus;
  com: V3;
  massKg: number;
  hull: P2[]; // 地面支撑多边形（XZ）
  marginMm: number; // 到最近边的有符号裕度（内正外负）
  pivot: PivotEdge | null;
  reactions: Reaction[];
  solved: boolean;
}

export type FixType = 'tile-slope' | 'strap' | 'support-add';
export interface Fix {
  type: FixType;
  targetId: string;
  patch?: Partial<TileParam>;
  skuId?: string; // strap：SKU id 或 'custom:NNN'
  slotId?: string; // support-add
  label: string;
}

export type ChangeSeverity = 'must' | 'should';
export interface ChangeItem {
  id: string;
  severity: ChangeSeverity;
  category: '砖面' | '连接条' | '支座' | '闭环';
  targetId: string;
  title: string;
  detail: string;
  before: string;
  after: string;
  fix: Fix | null;
}

/** 用户可调的设计输入。 */
export interface DesignInput {
  generation: 2 | 3;
  variantId: VariantId;
  /** 起伏幅度倍率 0.6..1.4 */
  reliefScale: number;
  materialId: MaterialId;
  /** 每砖人工参数覆盖（厚度/坡度/坡向/深度） */
  overrides: Record<string, Partial<TileParam>>;
  /** 连接条指定：seamId -> skuId 或 'custom:毫米'；缺省按策略自动选配 */
  strapAssign: Record<string, string>;
  strapPolicy: 'auto' | 'fixed';
  fixedSkuId: string;
  /** 已启用的永久支座槽位 */
  supportIds: string[];
  /** 工程顺序中使用的临时支撑槽位 */
  tempIds: string[];
}

export interface PlanSummary {
  tileCount: number;
  seamCount: number;
  loopCount: number;
  contourWidthMm: number;
  contourHeightMm: number;
  reliefRangeMm: number;
  maxSlopeDeg: number;
  totalMassKg: number;
  seamFailCount: number;
  loopFailCount: number;
  loopWarnCount: number;
  collisionCount: number;
  changeCount: number;
  mustChangeCount: number;
  stability: StabilityStatus;
  marginMm: number;
  buildable: boolean;
  checksum: string;
}

export interface Plan {
  input: DesignInput;
  contour: P2[]; // 有序外轮廓（所有方案共用）
  tiles: ScTile[];
  tileById: Map<string, ScTile>;
  edges: TopoEdge[];
  seams: Seam[];
  seamById: Map<string, Seam>;
  loops: LoopReport[];
  collisions: CollisionPair[];
  slots: SupportSlot[];
  slotById: Map<string, SupportSlot>;
  anchor3: Record<string, V3>; // slotId -> 锚固点 3D
  supportBodies: Record<string, Poly>; // slotId -> 支座几何体
  stability: StabilityReport;
  changes: ChangeItem[];
  summary: PlanSummary;
  /** 终态几何校验和（与装配顺序无关） */
  checksum: string;
}

// ---------- 装配顺序 ----------

export type SeqAction =
  | { t: 'support'; slotId: string; label: string }
  | { t: 'temp'; slotId: string; label: string }
  | { t: 'removeTemp'; slotId: string; label: string }
  | { t: 'tile'; tileId: string; strapIds: string[]; label: string }
  | { t: 'group'; tileIds: string[]; strapIds: string[]; label: string };

export interface ComponentGate {
  tileIds: string[];
  supportSlotIds: string[];
  massKg: number;
  com: V3;
  status: StabilityStatus;
  marginMm: number;
  pivot: PivotEdge | null;
  reason: string;
}

export interface StepGate {
  stepIndex: number;
  actionLabel: string;
  installedTiles: string[];
  installedStraps: string[];
  placedFixtures: string[];
  attachedSupports: string[];
  components: ComponentGate[];
  ok: boolean;
  worstMarginMm: number;
  note: string;
}

export interface CollapseEvent {
  stepIndex: number;
  componentTileIds: string[];
  kind: 'unsupported' | 'tip';
  reason: string;
  pivot: PivotEdge | null;
  com: V3;
  marginMm: number;
}

export interface SequenceTrace {
  id: 'A' | 'B';
  name: string;
  strategy: string;
  actions: SeqAction[];
  steps: StepGate[];
  collapse: CollapseEvent | null;
  completed: boolean;
  /** 走完后实际安装集合是否等于目标终态（全部砖/缝/永久支座，临时撑已拆） */
  reachesTarget: boolean;
  finalInstalledTiles: string[];
  finalInstalledStraps: string[];
  finalPlacedFixtures: string[];
  durationLabel: string;
}

export interface CrossCheck {
  planChecksum: string;
  seqA: SequenceTrace;
  seqB: SequenceTrace;
  sameFinalState: boolean;
  aPassed: boolean;
  bFailedAtStep: number | null;
  bCollapse: CollapseEvent | null;
  assertions: Array<{ name: string; pass: boolean; detail: string }>;
}

export interface SelfCheckResult {
  name: string;
  pass: boolean;
  detail: string;
}
