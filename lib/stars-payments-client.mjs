export async function cancelPendingStarsOrder(orderId, accessToken) {
  if (typeof orderId !== 'string' || !orderId || typeof accessToken !== 'string' || !accessToken) return false;
  try {
    const response = await fetch('/api/payments/cancel-invoice', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + accessToken,
      },
      body: JSON.stringify({ orderId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    const payload = await response.json().catch(() => ({}));
    return Boolean(response.ok && payload?.ok);
  } catch {
    return false;
  }
}
