import axios, {
  AxiosError,
  AxiosProxyConfig,
  AxiosRequestConfig,
  HttpStatusCode,
  RawAxiosRequestHeaders,
} from "axios";
import EventEmitter from "events";
import https from "https";
import { decryptString } from "../source/onetouchtv-crypto.js";
import {
  FlareSolverrCookie,
  getFlareSolverr,
  parseDataFromFlaresolverr,
} from "./browser/flaresolverr.js";
import { cache, TTL_MS } from "./cache.js";
import {
  DECRYPTIT_HOST,
  DECRYPTIT_ORIGIN,
  FILECRYPT_HOST,
  FILECRYPT_ORIGIN,
  GOFILE_HOST,
  GOFILE_ORIGIN,
  MKVDRAMA_HOST,
  MKVDRAMA_ORIGIN,
  ONETOUCHTV_ORIGIN,
  VIEWCRATE_HOST,
  VIEWCRATE_ORIGIN,
} from "./constant.js";
import { ENV } from "./env.js";
import { FlareSolverrError, RateLimitError } from "./error.js";
import { Logger } from "./logger.js";
import { getWebshareProxyConfig } from "./proxy/webshare.js";
import { matchesAnyHost, matchesHost } from "./url-validation.js";

// process.setMaxListeners(20);
EventEmitter.defaultMaxListeners = 23;
const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 20,
  maxFreeSockets: 10,
  timeout: 60000,
});

function createClient(
  // maxRequests: number,
  // duration: string = "1s",
  headers: Record<string, string> = {},
  proxy?: AxiosProxyConfig,
) {
  const axiosConfig: AxiosRequestConfig = {
    httpsAgent,
    headers,
  };
  if (proxy) axiosConfig.proxy = proxy;
  const instance = axios.create(axiosConfig);
  return instance;
  // when need to queue requests to avoid rate limit, use this:
  // return rateLimit(instance, {
  //   limits: [{ maxRequests, duration }],
  // });
}

const defaultClient = createClient({
  "User-Agent": ENV.USER_AGENT,
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.5",
  "Accept-Encoding": "gzip, deflate",
  Connection: "keep-alive",
  "Upgrade-Insecure-Requests": "1",
});

const viewcrateClient = createClient({
  "User-Agent": ENV.USER_AGENT,
  Accept: "text/html",
  Origin: VIEWCRATE_ORIGIN,
  Referer: VIEWCRATE_ORIGIN,
});

const filecryptClient = createClient({
  "User-Agent": ENV.USER_AGENT,
  Accept: "text/html",
  Origin: FILECRYPT_ORIGIN,
  Referer: FILECRYPT_ORIGIN,
});

const decryptitClient = createClient({
  "User-Agent": ENV.USER_AGENT,
  Accept: "application/json, text/javascript, */*",
  "Accept-Language": "en-US,en;q=0.5",
  "X-Requested-With": "XMLHttpRequest",
  Host: DECRYPTIT_HOST,
  Origin: DECRYPTIT_ORIGIN,
  Connection: "keep-alive",
  Referer: `${DECRYPTIT_ORIGIN}/`,
});

const gofileClient = createClient({
  "User-Agent": ENV.USER_AGENT,
  Accept: "application/json",
  Origin: GOFILE_ORIGIN,
  Connection: "keep-alive",
  Referer: `${GOFILE_ORIGIN}/`,
  Authorization: `Bearer ${ENV.GOFILE_TOKEN}`,
  "X-Website-Token":
    "4d3b34b24ce25cd943a73caf8c59f29d65a61ec11370f3630d53bc2dd37e42e9",
});

const kisskhClient = createClient(
  {
    "User-Agent": ENV.USER_AGENT,
    Accept: "application/json",
  },
  getWebshareProxyConfig(),
);

const onetouchtvHost = Buffer.from("YXBpMy5kZXZjb3JwLm1l=", "base64").toString(
  "utf-8",
);
const onetouchtvClient = createClient(
  {
    "User-Agent": ENV.USER_AGENT,
    Accept: "*/*",
    Origin: ONETOUCHTV_ORIGIN,
    Referer: ONETOUCHTV_ORIGIN,
  },
  getWebshareProxyConfig(),
);
onetouchtvClient.interceptors.response.use((response) => {
  response.data = decryptString(response.data);
  return response;
});

const mkvdramaClient = createClient(
  {
    "User-Agent": ENV.USER_AGENT,
    Accept: "text/html",
    Origin: MKVDRAMA_ORIGIN,
    Referer: MKVDRAMA_ORIGIN,
  },
  getWebshareProxyConfig(),
);

function getClient(url: string) {
  switch (true) {
    case matchesAnyHost(
      url,
      ENV.KISSKH_URLS.map((url) => new URL(url).hostname),
    ):
      return kisskhClient;
    case matchesHost(url, onetouchtvHost):
      return onetouchtvClient;
    case matchesHost(url, MKVDRAMA_HOST):
      return mkvdramaClient;
    case matchesHost(url, VIEWCRATE_HOST):
      return viewcrateClient;
    case matchesHost(url, FILECRYPT_HOST):
      return filecryptClient;
    case matchesHost(url, DECRYPTIT_HOST):
      return decryptitClient;
    case matchesHost(url, GOFILE_HOST):
      return gofileClient;
    default:
      return defaultClient;
  }
}
const cacheClients = [
  viewcrateClient,
  filecryptClient,
  decryptitClient,
  kisskhClient,
  onetouchtvClient,
  mkvdramaClient,
];

const logger = new Logger("AXIOS");
let pendingKisskhCookieRefresh: Promise<{
  url: string;
  response: string;
  cookies: FlareSolverrCookie[] | null;
  userAgent: string | null;
}> | null = null;

async function refreshKisskhCookies(url: string) {
  if (!pendingKisskhCookieRefresh) {
    pendingKisskhCookieRefresh = (async () => {
      const response = await getFlareSolverr(url, "kisskh", 3);
      if (!response?.solution?.response) {
        throw new FlareSolverrError("No response from flaresolverr");
      }
      const cookies =
        response.solution.cookies && response.solution.cookies.length > 0
          ? response.solution.cookies
          : null;
      const userAgent = response.solution.userAgent ?? null;
      if (cookies) {
        cache.set("kisskh:cookies", cookies, TTL_MS.stream);
      }
      if (userAgent) {
        cache.set("kisskh:userAgent", userAgent, TTL_MS.stream);
      }
      return {
        url,
        response: response.solution.response,
        cookies,
        userAgent,
      };
    })().finally(() => {
      pendingKisskhCookieRefresh = null;
    });
  }
  return pendingKisskhCookieRefresh;
}
export async function axiosGet<T>(
  url: string,
  config?: AxiosRequestConfig,
  cacheMs: number = 2 * 60 * 60 * 1000,
): Promise<T | null> {
  const urlKey = `url:${url}`;
  const cacheData = cache.get(urlKey);
  if (cacheData) return cacheData;
  let lastError: AxiosError | unknown;
  const http = getClient(url);
  let attempt = 0;
  let timeout = 0;
  let isRateLimit = false;

  // Global timeout wrapper to prevent hanging forever
  const globalTimeout = ENV.RETRY_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), globalTimeout);

  try {
    while (true) {
      attempt++;
      try {
        let cookies: FlareSolverrCookie[] = cache.get("kisskh:cookies");
        let userAgent: string = cache.get("kisskh:userAgent");
        const useFlaresolverrCookie =
          http == kisskhClient &&
          ENV.KISSKH_USE_FLARESOLVERR &&
          cookies == null;
        if (useFlaresolverrCookie) {
          const isPngApi = /\.png(\?|$)/i.test(url);
          const solveUrl = isPngApi ? `${new URL(url).origin}/` : url;
          const refreshed = await refreshKisskhCookies(solveUrl);
          if (!isPngApi && refreshed.url === url && refreshed.response) {
            clearTimeout(timeoutId);
            const data = parseDataFromFlaresolverr(refreshed.response);
            if (cacheClients.includes(http)) {
              cache.set(urlKey, data, cacheMs);
            }
            return data as T;
          }
          if (refreshed.cookies) {
            cookies = refreshed.cookies;
          } else if (!isPngApi) {
            // Solver bypassed challenge without issuing cf_clearance (e.g. TRAWL/Camoufox)
            const directSol = await getFlareSolverr(url, "kisskh", 3);
            if (!directSol?.solution?.response) {
              throw new FlareSolverrError("No response from flaresolverr");
            }
            clearTimeout(timeoutId);
            const data = parseDataFromFlaresolverr(directSol.solution.response);
            if (cacheClients.includes(http)) {
              cache.set(urlKey, data, cacheMs);
            }
            return data as T;
          }
          if (refreshed.userAgent) userAgent = refreshed.userAgent;
        }
        const headers: RawAxiosRequestHeaders = { ...config?.headers };
        if (cookies)
          headers.Cookie = cookies
            .map((c) => `${c.name}=${c.value}`)
            .join("; ");
        if (userAgent) headers["User-Agent"] = userAgent;

        const axiosConfig = {
          timeout: 10000,
          ...config,
          headers,
          signal: controller.signal as any,
        };
        const response = await http.get(url, axiosConfig);
        clearTimeout(timeoutId);
        const data = response.data;
        if (cacheClients.includes(http)) {
          cache.set(urlKey, data, cacheMs);
        }
        return data as T;
      } catch (error: AxiosError | unknown) {
        lastError = error;
        const errorStatus =
          error instanceof AxiosError && error.response?.status;
        if (
          http === kisskhClient &&
          errorStatus === HttpStatusCode.Forbidden &&
          ENV.FLARESOLVERR_URL
        ) {
          cache.delete("kisskh:cookies");
          cache.delete("kisskh:userAgent");
          // Dynamic auto-fallback: solve Cloudflare on the origin HTML page (never .png)
          // to obtain fresh cf_clearance cookies & User-Agent, then retry direct.
          try {
            const isPngApi = /\.png(\?|$)/i.test(url);
            const solveUrl = isPngApi ? `${new URL(url).origin}/` : url;
            logger.warn(
              `KissKH 403 on ${url} — auto-falling back to FlareSolverr via ${solveUrl}`,
            );
            const refreshed = await refreshKisskhCookies(solveUrl);
            if (!isPngApi && refreshed.url === url && refreshed.response) {
              clearTimeout(timeoutId);
              const data = parseDataFromFlaresolverr(refreshed.response);
              if (cacheClients.includes(http)) {
                cache.set(urlKey, data, cacheMs);
              }
              return data as T;
            }
          } catch (fsErr) {
            logger.warn(`KissKH FlareSolverr auto-fallback failed: ${fsErr}`);
          }
        }
        isRateLimit =
          errorStatus === HttpStatusCode.TooManyRequests ||
          errorStatus === HttpStatusCode.UnavailableForLegalReasons ||
          errorStatus === HttpStatusCode.Forbidden;
        if (http === onetouchtvClient) {
          logger.log(`Error ${(error as AxiosError).response?.data}`);
          isRateLimit =
            isRateLimit ||
            errorStatus === HttpStatusCode.NotFound ||
            errorStatus === HttpStatusCode.Forbidden;
        }
        const isRetryable =
          isRateLimit || errorStatus === HttpStatusCode.ServiceUnavailable;
        if (!isRetryable) break;
        const delay = ENV.RETRY_DELAY_MS * attempt;
        logger.log(`Retry ${attempt} | ${url}`);
        const retryAfter = delay + Math.random() * ENV.RETRY_JITTER_MS;
        timeout += retryAfter;
        if (timeout >= ENV.RETRY_TIMEOUT_MS) {
          logger.log(`Max timeout ${ENV.RETRY_TIMEOUT_MS}ms reached | ${url}`);
          break;
        }
        await new Promise((r) => setTimeout(r, retryAfter));
      }
    }
  } finally {
    clearTimeout(timeoutId);
  }

  if (isRateLimit) {
    throw new RateLimitError(url);
  }
  logger.error(`Fail GET | ${url} ${lastError}`);
  return null;
}

export async function axiosHead<T>(
  url: string,
  config?: AxiosRequestConfig,
): Promise<boolean> {
  const urlKey = `head:url:${url}`;
  const cacheData = cache.get(urlKey);
  if (cacheData) return cacheData;
  let lastError: AxiosError | unknown;
  let attempt = 0;
  let timeout = 0;
  while (true) {
    attempt++;
    try {
      await defaultClient.head(url, { timeout: 10000, ...config });
      cache.set(urlKey, true, 24 * 60 * 60 * 1000);
      return true;
    } catch (error) {
      lastError = error;
      const status =
        error instanceof AxiosError ? error.response?.status : undefined;
      const isRateLimit = status === HttpStatusCode.TooManyRequests;
      if (!isRateLimit) break;
      const delay = ENV.RETRY_DELAY_MS * attempt;
      logger.log(`Retry ${attempt} HEAD | ${url}`);
      const retryAfter = delay + Math.random() * ENV.RETRY_JITTER_MS;
      timeout += retryAfter;
      if (timeout >= ENV.RETRY_TIMEOUT_MS) {
        logger.log(`Max timeout ${ENV.RETRY_TIMEOUT_MS}ms reached | ${url}`);
        break;
      }
      await new Promise((r) => setTimeout(r, retryAfter));
    }
  }
  if (
    !(
      lastError instanceof AxiosError &&
      lastError.response?.status === HttpStatusCode.NotFound
    )
  ) {
    logger.error(`Fail HEAD | ${url}, ${lastError}`);
  }
  cache.set(urlKey, false, 4 * 60 * 60 * 1000);
  return false;
}
export async function axiosPost<T>(
  url: string,
  postData?: string,
  config?: AxiosRequestConfig,
  cacheMs: number = 2 * 60 * 60 * 1000,
): Promise<T | null> {
  const urlKey = `url:${url}:${postData}`;
  const cacheData = cache.get(urlKey);
  if (cacheData) return cacheData;
  let lastError: AxiosError | unknown;
  const http = getClient(url);
  let attempt = 0;
  let timeout = 0;
  let isRateLimit = false;
  while (true) {
    attempt++;
    try {
      const response = await http.post(url, postData, config);
      const data = response.data;
      if (cacheClients.includes(http)) {
        cache.set(urlKey, data, cacheMs);
      }
      return data as T;
    } catch (error: AxiosError | unknown) {
      lastError = error;
      const errorStatus = error instanceof AxiosError && error.response?.status;
      isRateLimit = errorStatus === HttpStatusCode.TooManyRequests;
      if (!isRateLimit) break;
      const delay = ENV.RETRY_DELAY_MS * attempt;
      logger.log(`Retry ${attempt} | ${url}`);
      const retryAfter = delay + Math.random() * ENV.RETRY_JITTER_MS;
      timeout += retryAfter;
      if (timeout >= ENV.RETRY_TIMEOUT_MS) {
        logger.log(`Max timeout ${ENV.RETRY_TIMEOUT_MS}ms reached | ${url}`);
        break;
      }
      await new Promise((r) => setTimeout(r, retryAfter));
    }
  }
  logger.error(`Fail POST | ${url}, ${lastError}`);
  cache.set(urlKey, null, 4 * 60 * 60 * 1000);
  return null;
}
