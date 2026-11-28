export function normalizeChecklistIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => typeof id === 'string' && id.trim().length > 0))];
}

export function toggleChecklistId(value, taskId) {
  if (typeof taskId !== 'string' || taskId.trim().length === 0) {
    return normalizeChecklistIds(value);
  }
  const current = normalizeChecklistIds(value);
  return current.includes(taskId)
    ? current.filter((id) => id !== taskId)
    : [...current, taskId];
}

export function restoreChecklistId(value, taskId, wasChecked) {
  if (typeof taskId !== 'string' || taskId.trim().length === 0) {
    return normalizeChecklistIds(value);
  }
  const current = normalizeChecklistIds(value);
  if (wasChecked) return current.includes(taskId) ? current : [...current, taskId];
  return current.filter((id) => id !== taskId);
}

export function getChecklistProgress(tasks, checkedIds) {
  const safeTasks = Array.isArray(tasks) ? tasks.filter((task) => task && typeof task.id === 'string') : [];
  const checked = new Set(normalizeChecklistIds(checkedIds));
  const completed = safeTasks.filter((task) => checked.has(task.id)).length;
  return {
    completed,
    total: safeTasks.length,
    percent: safeTasks.length ? Math.round((completed / safeTasks.length) * 100) : 0,
  };
}
