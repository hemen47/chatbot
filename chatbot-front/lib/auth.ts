// The JWT lives in localStorage: simple, fine for this demo. A production app
// would prefer an httpOnly cookie (not readable by injected scripts).
const KEY = "chatbot.token";
const USER_KEY = "chatbot.user";

export const getToken = (): string | null =>
  typeof window === "undefined" ? null : localStorage.getItem(KEY);
export const setToken = (token: string): void => localStorage.setItem(KEY, token);
export const clearToken = (): void => {
  localStorage.removeItem(KEY);
  localStorage.removeItem(USER_KEY);
};

/** Display-only copy of the signed-in user's email (for the sidebar). */
export const getUserEmail = (): string | null =>
  typeof window === "undefined" ? null : localStorage.getItem(USER_KEY);
export const setUserEmail = (email: string): void => localStorage.setItem(USER_KEY, email);
