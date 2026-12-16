// One marker per member on this device. Never persist names, callsigns, or results.
const read = new Map();
export function unreadReport(owner, report) {
  if (typeof owner !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(owner) ||
      !Number.isSafeInteger(report?.id) || report.id < 1 ||
      typeof report.name !== 'string' || !report.name.trim() || report.name.length > 128 ||
      typeof report.reviewedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(report.reviewedAt) ||
      !Number.isFinite(Date.parse(report.reviewedAt))) return null;
  const key = 'usaw-skirmesh-read:' + owner;
  const marker = report.id + '-' + Date.parse(report.reviewedAt);
  if (read.get(key) === marker) return null;
  try { if (localStorage.getItem(key) === marker) return null; } catch { /* Private browsing. */ }
  return {
    name: report.name.trim(),
    dismiss() {
      read.set(key, marker);
      try { localStorage.setItem(key, marker); } catch { /* Remember until the app closes. */ }
    },
  };
}
