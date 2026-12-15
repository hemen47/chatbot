// The JWT lives in localStorage: simple, fine for this demo. A production app
// would prefer an httpOnly cookie (not readable by injected scripts).
const KEY = "chatbot.token";

export const getToken = (): string | null =>
  typeof window === "undefined" ? null : localStorage.getItem(KEY);
export const setToken = (token: string): void => localStorage.setItem(KEY, token);
export const clearToken = (): void => localStorage.removeItem(KEY);
