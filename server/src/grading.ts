/**
 * 鲜叶判级逻辑（前后端保持同一套规则，web/src/grading.ts 为镜像）。
 *
 * 收青员抽一把鲜叶，数其中三种形态的芽叶个数：
 *   c1 一芽一叶（一个芽 + 一片叶）
 *   c2 一芽两叶（一个芽 + 两片叶）
 *   c3 对夹叶（两片对生叶、无芽）
 *
 * 定级规则（阈值可在工价设置页调整，存 settings 表）：
 *   1. 一芽一叶占比 >= specialThreshold（默认 0.60）          -> special 特级
 *      （“一芽一叶占到规定比例以上才算特级”）
 *   2. 否则一芽一叶占比 >= bud1MinRatio（默认 0.35）且为三者最多 -> bud1 一芽一叶
 *   3. 否则一芽两叶占比 >= bud2MinRatio（默认 0.40）或为最多   -> bud2 一芽两叶
 *   4. 其余                                                 -> duijia 对夹叶
 * 收青员可以人工改判，改判动作会记录 grade_overridden；事后更正走审计。
 */

export type GradeCode = 'special' | 'bud1' | 'bud2' | 'duijia';

export interface GradeDef {
  code: GradeCode;
  name: string;
  short: string;
  desc: string;
  color: string; // 前端用色
  order: number;
}

export const GRADES: GradeDef[] = [
  { code: 'special', name: '特级', short: '特级·一芽一叶', desc: '一芽一叶占比达到规定比例（默认≥60%）', color: '#c2410c', order: 0 },
  { code: 'bud1', name: '一芽一叶', short: '一芽一叶', desc: '以一芽一叶为主，未达特级比例', color: '#15803d', order: 1 },
  { code: 'bud2', name: '一芽两叶', short: '一芽两叶', desc: '以一芽两叶为主', color: '#65a30d', order: 2 },
  { code: 'duijia', name: '对夹叶', short: '对夹叶', desc: '对夹叶为主，无芽', color: '#a16207', order: 3 },
];

export const GRADE_MAP: Record<GradeCode, GradeDef> = GRADES.reduce(
  (acc, g) => ({ ...acc, [g.code]: g }),
  {} as Record<GradeCode, GradeDef>,
);

export const DEFAULT_SETTINGS: Record<string, string> = {
  special_threshold: '0.60', // 特级：一芽一叶占比阈值
  bud1_min_ratio: '0.35', // 一芽一叶级最低占比
  bud2_min_ratio: '0.40', // 一芽两叶级最低占比
  season_start: '2026-03-16',
  season_end: '2026-04-24',
};

export interface SampleCounts {
  c1: number;
  c2: number;
  c3: number;
}

export interface GradeResult {
  grade: GradeCode;
  total: number;
  ratioC1: number;
  ratioC2: number;
  ratioC3: number;
  matchedRule: string;
}

export function classifySample(
  sample: SampleCounts,
  settings: Record<string, string> = DEFAULT_SETTINGS,
): GradeResult {
  const c1 = Math.max(0, Math.floor(sample.c1 || 0));
  const c2 = Math.max(0, Math.floor(sample.c2 || 0));
  const c3 = Math.max(0, Math.floor(sample.c3 || 0));
  const total = c1 + c2 + c3;
  const specialThreshold = Number(settings.special_threshold ?? 0.6);
  const bud1Min = Number(settings.bud1_min_ratio ?? 0.35);
  const bud2Min = Number(settings.bud2_min_ratio ?? 0.4);

  if (total === 0) {
    return { grade: 'duijia', total: 0, ratioC1: 0, ratioC2: 0, ratioC3: 0, matchedRule: 'empty' };
  }

  const r1 = c1 / total;
  const r2 = c2 / total;
  const r3 = c3 / total;

  if (r1 >= specialThreshold) {
    return { grade: 'special', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'special_ratio' };
  }
  if (r1 >= bud1Min && c1 >= c2 && c1 >= c3) {
    return { grade: 'bud1', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'bud1_dominant' };
  }
  if (r2 >= bud2Min || (c2 >= c1 && c2 >= c3)) {
    return { grade: 'bud2', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'bud2_dominant' };
  }
  return { grade: 'duijia', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'duijia_rest' };
}

export function gradeName(code: string): string {
  return GRADE_MAP[code as GradeCode]?.name ?? code;
}

/** 计酬口径：status=normal，且未被判定为重复剔除、且未处于待核对的疑似重复 */
export const PAYABLE_SQL = `
  r.status = 'normal'
  AND COALESCE(r.dup_resolution, '') <> 'exclude'
  AND NOT (r.dup_flag = 1 AND r.dup_resolution IS NULL)
`;
