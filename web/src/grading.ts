// 与 server/src/grading.ts 保持同一套判级规则
export type GradeCode = 'special' | 'bud1' | 'bud2' | 'duijia';

export interface GradeDef {
  code: GradeCode;
  name: string;
  short: string;
  desc: string;
  color: string;
  bg: string;
  order: number;
}

export const GRADES: GradeDef[] = [
  { code: 'special', name: '特级', short: '特级·一芽一叶', desc: '一芽一叶占比≥规定比例（默认60%）', color: '#c2410c', bg: '#fff7ed', order: 0 },
  { code: 'bud1', name: '一芽一叶', short: '一芽一叶', desc: '以一芽一叶为主，未达特级比例', color: '#15803d', bg: '#f0fdf4', order: 1 },
  { code: 'bud2', name: '一芽两叶', short: '一芽两叶', desc: '以一芽两叶为主', color: '#4d7c0f', bg: '#f7fee7', order: 2 },
  { code: 'duijia', name: '对夹叶', short: '对夹叶', desc: '对夹叶为主、无芽', color: '#a16207', bg: '#fefce8', order: 3 },
];

export const GRADE_MAP: Record<GradeCode, GradeDef> = Object.fromEntries(GRADES.map((g) => [g.code, g])) as Record<GradeCode, GradeDef>;

export const DEFAULT_SETTINGS: Record<string, string> = {
  special_threshold: '0.6',
  bud1_min_ratio: '0.35',
  bud2_min_ratio: '0.4',
};

export interface SampleCounts { c1: number; c2: number; c3: number }
export interface GradeResult { grade: GradeCode; total: number; ratioC1: number; ratioC2: number; ratioC3: number; matchedRule: string }

export function classifySample(sample: SampleCounts, settings: Record<string, string> = DEFAULT_SETTINGS): GradeResult {
  const c1 = Math.max(0, Math.floor(sample.c1 || 0));
  const c2 = Math.max(0, Math.floor(sample.c2 || 0));
  const c3 = Math.max(0, Math.floor(sample.c3 || 0));
  const total = c1 + c2 + c3;
  const st = Number(settings.special_threshold ?? 0.6);
  const b1 = Number(settings.bud1_min_ratio ?? 0.35);
  const b2 = Number(settings.bud2_min_ratio ?? 0.4);
  if (total === 0) return { grade: 'duijia', total, ratioC1: 0, ratioC2: 0, ratioC3: 0, matchedRule: 'empty' };
  const r1 = c1 / total, r2 = c2 / total, r3 = c3 / total;
  if (r1 >= st) return { grade: 'special', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'special_ratio' };
  if (r1 >= b1 && c1 >= c2 && c1 >= c3) return { grade: 'bud1', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'bud1_dominant' };
  if (r2 >= b2 || (c2 >= c1 && c2 >= c3)) return { grade: 'bud2', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'bud2_dominant' };
  return { grade: 'duijia', total, ratioC1: r1, ratioC2: r2, ratioC3: r3, matchedRule: 'duijia_rest' };
}

export const REJECT_REASONS: { code: string; label: string; desc: string; color: string }[] = [
  { code: 'heat_red', label: '发热发红', desc: '捂压发热、叶片红褐、有闷味，整筐退回', color: '#b91c1c' },
  { code: 'foreign', label: '混有异物', desc: '夹带树枝、竹屑、塑料等异物', color: '#b45309' },
  { code: 'wet', label: '雨水过重', desc: '带水未沥干，有霉变风险', color: '#1d4ed8' },
  { code: 'other', label: '品质不达标', desc: '老叶混杂、达不到收青标准', color: '#6b7280' },
];

export function fmtMoney(n: number | null | undefined): string {
  const v = Number(n || 0);
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function fmtJin(n: number | null | undefined): string {
  return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
}
export function fmtTime(s?: string | null): string {
  if (!s) return '';
  // 'YYYY-MM-DD HH:MM:SS' -> 'MM-DD HH:MM'
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})[ ](\d{2}):(\d{2})/);
  return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : s;
}
export function fmtDate(s?: string | null): string {
  if (!s) return '';
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[2])}月${Number(m[3])}日` : s;
}
export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'u-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
