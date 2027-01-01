export const LIMIT = 1_000_000_000;
export const PART = 8 * 1024 * 1024;
export const DAY = 86400000;
export function manifest(list) {
  if (!Array.isArray(list) || !list.length || list.length > 20) return null;
  let total = 0;
  const files = [];
  for (const item of list) {
    const { name, size } = item || {};
    if (
      typeof name !== "string" ||
      !name.length ||
      name.length > 255 ||
      /[\x00-\x1f/\\]/.test(name) ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size > LIMIT - total
    )
      return null;
    files.push({ name, size, offset: total });
    total += size;
  }
  return { files, total };
}
export function newCode() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(8)),
    (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32],
  ).join("");
}
