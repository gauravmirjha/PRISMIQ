import { z } from "zod";

export interface SearchResult {
  url: string;
  title: string;
}
export interface SearchProvider {
  id: string;
  search(query: string, count: number, signal: AbortSignal): Promise<SearchResult[]>;
}
export class SearchError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

const responseSchema = z.object({
  web: z.object({ results: z.array(z.object({ url: z.string(), title: z.string() })) }).optional(),
});

/** Brave Search API, https://api-dashboard.search.brave.com/app/documentation */
export class BraveSearch implements SearchProvider {
  readonly id = "brave";
  private readonly apiKey: string;
  private readonly endpoint: string;
  constructor(apiKey: string, endpoint = "https://api.search.brave.com/res/v1/web/search") {
    this.apiKey = apiKey;
    this.endpoint = endpoint;
  }
  async search(query: string, count: number, signal: AbortSignal): Promise<SearchResult[]> {
    const url = new URL(this.endpoint);
    url.searchParams.set("q", query);
    url.searchParams.set("count", String(count));
    const res = await fetch(url, {
      headers: { accept: "application/json", "x-subscription-token": this.apiKey },
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!res.ok) throw new SearchError(`Brave Search answered with HTTP ${res.status}`, res.status === 429 || res.status >= 500);
    return (responseSchema.parse(await res.json()).web?.results ?? []).map(({ url, title }) => ({ url, title }));
  }
}

export function searchFromEnv(env: Record<string, string | undefined> = process.env): SearchProvider | null {
  const key = env.BRAVE_SEARCH_API_KEY?.trim();
  return key ? new BraveSearch(key) : null;
}
