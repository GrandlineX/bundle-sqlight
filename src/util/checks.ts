import type { CheckState } from '@grandlinex/core';

/** Replace texts and quoted names by spaces, all positions stay the same */
export function withoutTexts(sql: string): string {
  return sql.replace(
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]/g,
    (el) => ' '.repeat(el.length),
  );
}

/** Find the `CHECK` constraints in a `CREATE TABLE`, SQLite only keeps the text */
export function findChecks(sql: string): CheckState[] {
  const plain = withoutTexts(sql);
  const out: CheckState[] = [];
  const start = /(?:\bCONSTRAINT\s+(\w+)\s+)?\bCHECK\s*\(/gi;
  let match = start.exec(plain);
  while (match) {
    const from = start.lastIndex;
    let depth = 1;
    let i = from;
    while (depth > 0 && i < plain.length) {
      if (plain[i] === '(') {
        depth += 1;
      } else if (plain[i] === ')') {
        depth -= 1;
      }
      i += 1;
    }
    out.push({
      name: match[1] ?? `check_${out.length + 1}`,
      expression: sql.substring(from, i - 1),
    });
    start.lastIndex = i;
    match = start.exec(plain);
  }
  return out;
}
