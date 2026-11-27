export function getWinnerProgress(completedKeys = [], items = []) {
  const completed = new Set(Array.isArray(completedKeys) ? completedKeys : []);
  const safeItems = Array.isArray(items) ? items : [];
  const total = safeItems.length;
  const done = safeItems.reduce((count, item) => count + (completed.has(item?.id) ? 1 : 0), 0);
  return { completed: done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}
