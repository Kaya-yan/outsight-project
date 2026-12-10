/**
 * 编码信度计算（纯函数，供 抽样信度 接口调用）
 *
 * 三层口径：
 *  1) 框架层：5 类单标签 Cohen's Kappa（每篇一个主框架）
 *  2) 节点层：仅在「双方任一方选中的节点并集」上做二元 Kappa
 *     （避免把 134 个未选节点计入 n00 造成虚高——旧算法的主要问题）
 *  3) 属性层：每个属性做二元 Kappa，并给出宏平均
 */

export interface LabelPair {
  a: string;
  b: string;
}

/** 多类 Cohen's Kappa */
export function cohenKappaMulti(pairs: LabelPair[]): { kappa: number; po: number; pe: number; n: number } {
  const n = pairs.length;
  if (n === 0) return { kappa: 0, po: 0, pe: 0, n: 0 };
  const po = pairs.filter((p) => p.a === p.b).length / n;

  const pa = new Map<string, number>();
  const pb = new Map<string, number>();
  for (const p of pairs) {
    pa.set(p.a, (pa.get(p.a) ?? 0) + 1);
    pb.set(p.b, (pb.get(p.b) ?? 0) + 1);
  }
  let pe = 0;
  for (const [label, count] of pa) {
    pe += (count / n) * ((pb.get(label) ?? 0) / n);
  }
  const kappa = Math.abs(1 - pe) < 1e-9 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
  return { kappa, po, pe, n };
}

/** 二元 Kappa（给定 2×2 计数） */
export function cohenKappaBinary(n11: number, n10: number, n01: number, n00: number): number {
  const N = n11 + n10 + n01 + n00;
  if (N === 0) return 0;
  const po = (n11 + n00) / N;
  const pe = (((n11 + n10) / N) * ((n11 + n01) / N)) + (((n01 + n00) / N) * ((n10 + n00) / N));
  if (Math.abs(1 - pe) < 1e-9) return po === 1 ? 1 : 0;
  return (po - pe) / (1 - pe);
}

/** 节点集合层的二元 Kappa：只统计并集节点，避免未选节点稀释 */
export function kappaOverSets(setPairs: Array<{ a: Set<string>; b: Set<string> }>): {
  kappa: number;
  matched: number;
  onlyA: number;
  onlyB: number;
  universe: number;
} {
  let n11 = 0, n10 = 0, n01 = 0;
  for (const { a, b } of setPairs) {
    const union = new Set([...a, ...b]);
    for (const item of union) {
      const inA = a.has(item);
      const inB = b.has(item);
      if (inA && inB) n11 += 1;
      else if (inA) n10 += 1;
      else n01 += 1;
    }
  }
  // 并集外的“双方都未选”不计入（这是与旧口径的关键差异）
  const kappa = cohenKappaBinary(n11, n10, n01, 0);
  return { kappa, matched: n11, onlyA: n10, onlyB: n01, universe: n11 + n10 + n01 };
}

/** 交集/并集（Jaccard） */
export function jaccard(setPairs: Array<{ a: Set<string>; b: Set<string> }>): number {
  let inter = 0, union = 0;
  for (const { a, b } of setPairs) {
    for (const x of a) if (b.has(x)) inter += 1;
    union += new Set([...a, ...b]).size;
  }
  return union === 0 ? 0 : inter / union;
}
