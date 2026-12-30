export function fmtBytes(n: number): string {
  if (n < 1024) return `${Math.round(n)} B`;
  const kib = n / 1024;
  return kib < 1024 ? `${kib.toFixed(kib < 100 ? 1 : 0)} KiB` : `${(kib / 1024).toFixed(2)} MiB`;
}

export const fmtMs = (n: number): string => (n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(2)} s`);
