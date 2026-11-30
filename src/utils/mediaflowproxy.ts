import { UserConfig } from "../lib/manifest.js";
import { ENV } from "./env.js";

export function getMediaflowproxyM3u8Url(
  url: string,
  config?: UserConfig,
  customHeaders?: Record<string, string>,
) {
  const mediaflowproxyUrl = config?.mfpUrl || ENV.MEDIAFLOW_PROXY_URL;
  if (!mediaflowproxyUrl) return url;
  const mediaflowproxyPass = config?.mfpPass || ENV.MEDIAFLOW_PROXY_PASSWORD;

  const targetUrl = new URL("/proxy/hls/manifest.m3u8", mediaflowproxyUrl);
  targetUrl.searchParams.set("d", url);
  if (mediaflowproxyPass) {
    targetUrl.searchParams.set("api_password", mediaflowproxyPass);
  }
  if (customHeaders && Object.keys(customHeaders).length > 0) {
    targetUrl.searchParams.set("headers", JSON.stringify(customHeaders));
  }
  return targetUrl.toString();
}

export function getMediaflowproxyTranscodeUrl(
  url: string,
  config?: UserConfig,
  customHeaders?: Record<string, string>,
) {
  const mediaflowproxyUrl = config?.mfpUrl || ENV.MEDIAFLOW_PROXY_URL;
  if (!mediaflowproxyUrl) return url;
  const mediaflowproxyPass = config?.mfpPass || ENV.MEDIAFLOW_PROXY_PASSWORD;

  const targetUrl = new URL("/proxy/transcode/playlist.m3u8", mediaflowproxyUrl);
  targetUrl.searchParams.set("d", url);
  if (mediaflowproxyPass) {
    targetUrl.searchParams.set("api_password", mediaflowproxyPass);
  }
  if (customHeaders && Object.keys(customHeaders).length > 0) {
    targetUrl.searchParams.set("headers", JSON.stringify(customHeaders));
  }
  return targetUrl.toString();
}

export function getMediaflowproxyStreamUrl(
  url: string,
  config?: UserConfig,
  customHeaders?: Record<string, string>,
) {
  const mediaflowproxyUrl = config?.mfpUrl || ENV.MEDIAFLOW_PROXY_URL;
  if (!mediaflowproxyUrl) return url;
  const mediaflowproxyPass = config?.mfpPass || ENV.MEDIAFLOW_PROXY_PASSWORD;

  const targetUrl = new URL("/proxy/stream", mediaflowproxyUrl);
  targetUrl.searchParams.set("d", url);
  if (mediaflowproxyPass) {
    targetUrl.searchParams.set("api_password", mediaflowproxyPass);
  }
  if (customHeaders && Object.keys(customHeaders).length > 0) {
    targetUrl.searchParams.set("headers", JSON.stringify(customHeaders));
  }
  return targetUrl.toString();
}
