export const EDITORIAL_STATUSES = Object.freeze(['needs_review', 'verified', 'ready_to_publish', 'published']);
export const EDITORIAL_PRIORITIES = Object.freeze(['critical', 'high', 'normal']);

export function isOfficialGovernmentSource(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && url.hostname.toLowerCase().endsWith('.gov');
  } catch {
    return false;
  }
}

export function canTransitionEditorial(article, target) {
  if (!article || article.status === 'archived') return false;
  const current = article.editorial_status || 'needs_review';
  const isDraft = article.status === 'draft';
  if (target === 'verified') return isDraft && current === 'needs_review' && isOfficialGovernmentSource(article.source_url);
  if (target === 'ready_to_publish') return isDraft && current === 'verified' && Boolean(article.last_verified_at) && isOfficialGovernmentSource(article.source_url);
  if (target === 'published') return isDraft && current === 'ready_to_publish' && Boolean(article.last_verified_at) && isOfficialGovernmentSource(article.source_url);
  if (target === 'needs_review') return isDraft && (current === 'verified' || current === 'ready_to_publish');
  return false;
}

const PRIORITY_RANK = Object.freeze({ critical: 0, high: 1, normal: 2 });
const STATUS_RANK = Object.freeze({ needs_review: 0, verified: 1, ready_to_publish: 2, published: 3 });

export function sortEditorialArticles(articles = []) {
  return [...articles].sort((a, b) => {
    const priority = (PRIORITY_RANK[a.priority] ?? 99) - (PRIORITY_RANK[b.priority] ?? 99);
    if (priority) return priority;
    const status = (STATUS_RANK[a.editorial_status] ?? 99) - (STATUS_RANK[b.editorial_status] ?? 99);
    if (status) return status;
    return new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0);
  });
}

export function summarizeEditorialQueue(articles = []) {
  const active = articles.filter(article => article.status !== 'archived');
  return {
    total: active.length,
    needs_review: active.filter(article => article.editorial_status === 'needs_review').length,
    verified: active.filter(article => article.editorial_status === 'verified').length,
    ready_to_publish: active.filter(article => article.editorial_status === 'ready_to_publish').length,
    published: active.filter(article => article.status === 'published' || article.editorial_status === 'published').length,
    critical: active.filter(article => article.priority === 'critical').length,
    high: active.filter(article => article.priority === 'high').length,
  };
}


export function isWithinEditorialDateRange(article, startDate, endDate) {
  if (!startDate && !endDate) return true;
  const value = article?.updated_at || article?.created_at;
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const dateKey = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
  return (!startDate || dateKey >= startDate) && (!endDate || dateKey <= endDate);
}
