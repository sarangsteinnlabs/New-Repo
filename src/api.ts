function getErrorMessage(payload: unknown): string | undefined {
  if (typeof payload !== "object" || payload === null || !("error" in payload)) {
    return undefined;
  }
  return typeof payload.error === "string" ? payload.error : undefined;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(
      response.ok
        ? "Unexpected response from the server."
        : `Server error (${response.status}). Check your deployment env vars and logs.`,
    );
  }

  if (!response.ok) {
    throw new Error(getErrorMessage(payload) ?? "Something went wrong. Please try again.");
  }
  return payload as T;
}
