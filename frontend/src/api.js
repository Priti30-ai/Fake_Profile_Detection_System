const API_BASE = (
  process.env.REACT_APP_API_URL ||
  (process.env.NODE_ENV === "production" ? "/api" : "http://localhost:5000/api")
).replace(/\/$/, "");

const TOKEN_KEY = "fpd_admin_token";

export const getToken = () => localStorage.getItem(TOKEN_KEY);

export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token);

export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export async function apiRequest(path, { method = "GET", body, token, signal } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      signal,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw error;
    }
    const networkError = new Error(
      "Cannot reach the server. Make sure the backend is running and try again."
    );
    networkError.isNetworkError = true;
    throw networkError;
  }

  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }

  if (!response.ok) {
    const requestError = new Error(
      data?.error || `Request failed with status ${response.status}`
    );
    requestError.status = response.status;
    throw requestError;
  }

  return data;
}

export { API_BASE };
