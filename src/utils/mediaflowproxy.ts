import { UserConfig } from "../lib/manifest.js";
import { ENV } from "./env.js";

function appendMediaflowHeaders(
  targetUrl: URL,
  customHeaders?: Record<string, string>,
) {
  if (!customHeaders) return;
  let hasOrigin = false;
  let refererValue: string | undefined;

  for (const [key, value] of Object.entries(customHeaders)) {
    if (!value) continue;
    const lowerKey = key.toLowerCase();
    targetUrl.searchParams.set(`h_${lowerKey}`, value);
    if (lowerKey === "origin") hasOrigin = true;
    if (lowerKey === "referer") refererValue = value;
  }

  // Auto-derive Origin from Referer if Referer was set without Origin
  if (!hasOrigin && refererValue) {
    try {
      targetUrl.searchParams.set("h_origin", new URL(refererValue).origin);
    } catch {
      // ignore invalid referer URL
    }
  }
}

function buildMediaflowUrl(
  pathname: string,
  url: string,
  config?: UserConfig,
  customHeaders?: Record<string, string>,
) {
  const mediaflowproxyUrl = config?.mfpUrl || ENV.MEDIAFLOW_PROXY_URL;
  if (!mediaflowproxyUrl) return url;
  const mediaflowproxyPass = config?.mfpPass || ENV.MEDIAFLOW_PROXY_PASSWORD;

  const targetUrl = new URL(pathname, mediaflowproxyUrl);
  targetUrl.searchParams.set("d", url);
  if (mediaflowproxyPass) {
    targetUrl.searchParams.set("api_password", mediaflowproxyPass);
  }
  appendMediaflowHeaders(targetUrl, customHeaders);
  return targetUrl.toString();
}

export function getMediaflowproxyM3u8Url(
  url: string,
  config?: UserConfig,
  customHeaders?: Record<string, string>,
) {
  return buildMediaflowUrl("/proxy/hls/manifest.m3u8", url, config, customHeaders);
}

export function getMediaflowproxyTranscodeUrl(
  url: string,
  config?: UserConfig,
  customHeaders?: Record<string, string>,
) {
  return buildMediaflowUrl(
    "/proxy/transcode/playlist.m3u8",
    url,
    config,
    customHeaders,
  );
}

export function getMediaflowproxyStreamUrl(
  url: string,
  config?: UserConfig,
  customHeaders?: Record<string, string>,
) {
  return buildMediaflowUrl("/proxy/stream", url, config, customHeaders);
}
