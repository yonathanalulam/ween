import { isNative } from "./native";
import { nativeJSON } from "./network";
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  if (isNative) return nativeJSON<T>(url, options);
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const data = await response.json().catch(() => ({
    error: "The reading room is unavailable. Please try again.",
  }));
  if (!response.ok)
    throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}
