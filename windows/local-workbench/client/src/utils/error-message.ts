export function extractErrorMessage(error: unknown, fallback: string): string {
  const err = error as any;
  const errorData = err?.response?.data?.error;
  if (!errorData) {
    return err?.message || fallback;
  }

  const message = errorData.message;
  const details = errorData.details;

  if (!details) {
    return message || fallback;
  }

  try {
    const parsed = typeof details === 'string' ? JSON.parse(details) : details;
    if (parsed.message && Array.isArray(parsed.message) && parsed.message.length > 0) {
      return parsed.message[0];
    }
    if (typeof parsed.message === 'string') {
      return parsed.message;
    }
  } catch {
    // details 不是 JSON，直接用 message
  }

  return message || fallback;
}
