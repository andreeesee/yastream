import {
  CatalogHandlerArgs,
  ContentType,
  MetaDetail,
  MetaPreview,
  Stream,
  Subtitle,
} from "@stremio-addon/sdk";
import crypto from "crypto";
import { Prefix, UserConfig } from "../lib/manifest.js";
import { axiosGet } from "../utils/axios.js";
import { cache, TTL_MS } from "../utils/cache.js";
import { ENV } from "../utils/env.js";
import { formatStreamTitle } from "../utils/format.js";
import { matchTitle, Search } from "../utils/fuse.js";
import { getMediaflowproxyM3u8Url } from "../utils/mediaflowproxy.js";
import { ContentDetail } from "./meta.js";
import { BaseProvider, Provider } from "./provider.js";

interface DramaniceSearchItem extends Search {
  url: string;
  poster?: string;
}

interface DecryptedSource {
  file: string;
  type: string;
  label?: string;
}

export class DramaniceScraper extends BaseProvider {
  supportedPrefix: Prefix[] = [
    Prefix.IMDB,
    Prefix.TMDB,
    Prefix.TVDB,
    Prefix.DRAMANICE,
  ];
  baseUrl = ENV.DRAMANICE_URL;

  constructor(name: Provider = Provider.DRAMANICE) {
    super(name);
  }

  async searchCatalog(
    args: CatalogHandlerArgs,
    config: UserConfig,
  ): Promise<MetaPreview[]> {
    return [];
  }

  async getCatalog(
    args: CatalogHandlerArgs,
    config: UserConfig,
  ): Promise<MetaPreview[]> {
    return [];
  }

  async getMeta(
    content: ContentDetail,
    type: ContentType,
  ): Promise<MetaDetail | null> {
    return null;
  }

  async getSubtitles(content: ContentDetail): Promise<Subtitle[]> {
    return [];
  }

  /**
   * Search for dramas on Dramanice by title
   */
  async searchDramanice(title: string): Promise<DramaniceSearchItem[]> {
    try {
      const searchUrl = `${this.baseUrl}/?s=${encodeURIComponent(title)}`;
      this.logger.log(`Searching Dramanice: ${searchUrl}`);
      const html = await axiosGet<string>(searchUrl, {
        headers: {
          ...this.headers,
          Referer: this.baseUrl,
        },
      });

      if (!html) return [];

      const results: DramaniceSearchItem[] = [];
      // Match each list item inside <ul class="items"> (search results use plain <li>, homepage uses <li class="SUB">)
      const ulMatch = html.match(
        /<ul[^>]*class=["'][^"']*\bitems\b[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i,
      );
      const listHtml = ulMatch?.[1] ?? "";
      const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let liMatch: RegExpExecArray | null;

      while ((liMatch = liRegex.exec(listHtml)) !== null) {
        const liBody = liMatch[1] ?? "";
        const aMatch = liBody.match(
          /<a\s+[^>]*href=["']([^"']+)["'][^>]*title=["']([^"']+)["']/i,
        );
        const imgMatch = liBody.match(
          /(?:data-src|src)=["'](https?:\/\/[^"']+)["']/i,
        );
        const rawHref = aMatch?.[1];
        const rawTitle = aMatch?.[2];
        const poster = imgMatch?.[1];

        if (rawHref && rawTitle) {
          const cleanUrl = rawHref.startsWith("http")
            ? rawHref
            : `${this.baseUrl}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
          // Clean title: remove "Episode XX" and "(YEAR)" for better fuzzy matching
          const cleanTitle = rawTitle
            .replace(/\s*episode\s*\d+/i, "")
            .replace(/\s*\(\d{4}\)/g, "")
            .trim();

          results.push({
            title: cleanTitle,
            url: cleanUrl,
            ...(poster ? { poster } : {}),
          });
        }
      }

      // Deduplicate results by URL
      const uniqueResults = Array.from(
        new Map(results.map((item) => [item.url, item])).values(),
      );
      return uniqueResults;
    } catch (err) {
      this.logger.error(`Error searching Dramanice for "${title}": ${err}`);
      return [];
    }
  }

  /**
   * Resolve the specific episode page URL from a drama's main or episode page
   */
  async getEpisodeUrl(
    dramaPageUrl: string,
    targetEpisode: number,
  ): Promise<string | null> {
    try {
      // Check if URL already has the target episode in its slug
      const epPattern = new RegExp(`-episode-${targetEpisode}/?$`, "i");
      if (epPattern.test(dramaPageUrl)) {
        return dramaPageUrl;
      }

      const html = await axiosGet<string>(dramaPageUrl, {
        headers: {
          ...this.headers,
          Referer: this.baseUrl,
        },
      });

      if (!html) return dramaPageUrl;

      // Extract all episode links from the episode container
      const epLinkRegex =
        /<a\s+[^>]*href=["']([^"']+)["'][^>]*title=["'][^"']*["'][^>]*>[\s\S]*?<span>\s*EP\s*(\d+)\s*<\/span>/gi;
      let match: RegExpExecArray | null;

      while ((match = epLinkRegex.exec(html)) !== null) {
        const epHref = match[1];
        const epNum = parseInt(match[2] ?? "0", 10);
        if (epNum === targetEpisode && epHref) {
          return epHref.startsWith("http")
            ? epHref
            : `${this.baseUrl}${epHref.startsWith("/") ? "" : "/"}${epHref}`;
        }
      }

      // Fallback: search for any link ending with -episode-{targetEpisode}/
      const fallbackRegex = new RegExp(
        `href=["']([^"']*-episode-${targetEpisode}/?)["']`,
        "i",
      );
      const fallbackMatch = html.match(fallbackRegex);
      if (fallbackMatch?.[1]) {
        const fallbackHref = fallbackMatch[1];
        return fallbackHref.startsWith("http")
          ? fallbackHref
          : `${this.baseUrl}${fallbackHref.startsWith("/") ? "" : "/"}${fallbackHref}`;
      }

      // Only fall back to main page for movies or episode 1; avoid returning wrong episode
      return targetEpisode <= 1 ? dramaPageUrl : null;
    } catch (err) {
      this.logger.error(`Error resolving episode URL from ${dramaPageUrl}: ${err}`);
      return targetEpisode <= 1 ? dramaPageUrl : null;
    }
  }

  /**
   * Decrypt AES payload inside player.dramavideo.se
   */
  private decryptPayload(html: string): DecryptedSource[] {
    try {
      const encDataMatch = html.match(/encData\s*=\s*["']([^"']+)["']/);
      const keyHexMatch = html.match(/keyHex\s*=\s*["']([^"']+)["']/);
      const ivHexMatch = html.match(/ivHex\s*=\s*["']([^"']+)["']/);

      if (!encDataMatch?.[1] || !keyHexMatch?.[1] || !ivHexMatch?.[1]) {
        return [];
      }

      const encData = encDataMatch[1];
      const keyHex = keyHexMatch[1];
      const ivHex = ivHexMatch[1];

      const key = Buffer.from(keyHex, "hex");
      const iv = Buffer.from(ivHex, "hex");

      const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(encData, "base64")),
        decipher.final(),
      ]);

      const decryptedHtml = decrypted.toString("utf8");

      // Extract JSON sources
      const sourcesMatch = decryptedHtml.match(
        /sources\s*=\s*JSON\.parse\(`([^`]+)`\)/,
      );
      if (sourcesMatch?.[1]) {
        const sources: DecryptedSource[] = JSON.parse(sourcesMatch[1]);
        return sources;
      }
      return [];
    } catch (err) {
      this.logger.error(`Decryption failed in Dramanice player: ${err}`);
      return [];
    }
  }

  /**
   * Fetch and decrypt stream sources from an episode page
   */
  async resolveStreams(
    episodePageUrl: string,
    config: UserConfig,
  ): Promise<DecryptedSource[]> {
    try {
      this.logger.log(`Fetching episode page: ${episodePageUrl}`);
      const epHtml = await axiosGet<string>(episodePageUrl, {
        headers: {
          ...this.headers,
          Referer: this.baseUrl,
        },
      });

      if (!epHtml) return [];

      // 1. Look for embed URL (dramavideo.se/watch?v=...)
      let embedUrl: string | null = null;
      const iframeMatch = epHtml.match(
        /<iframe[^>]+(?:data-src|src)=["']([^"']*dramavideo\.se[^"']*)["']/i,
      );
      if (iframeMatch?.[1]) {
        embedUrl = iframeMatch[1];
      } else {
        const serverMatch = epHtml.match(
          /data-video=["']([^"']*dramavideo\.se[^"']*)["']/i,
        );
        if (serverMatch?.[1]) {
          embedUrl = serverMatch[1];
        }
      }

      if (!embedUrl) {
        this.logger.warn(`No dramavideo embed found on ${episodePageUrl}`);
        return [];
      }

      this.logger.log(`Found embed URL: ${embedUrl}`);

      // 2. Fetch dramavideo watch page
      const watchHtml = await axiosGet<string>(embedUrl, {
        headers: {
          ...this.headers,
          Referer: this.baseUrl,
        },
      });

      if (!watchHtml) return [];

      // 3. Extract linkserver items (data-video & data-provider)
      const linkserverRegex =
        /<li[^>]*class=["'][^"']*linkserver[^"']*["'][^>]*data-provider=["']([^"']+)["'][^>]*data-video=["']([^"']+)["']/gi;
      let lsMatch: RegExpExecArray | null;
      const servers: { provider: string; video: string }[] = [];

      while ((lsMatch = linkserverRegex.exec(watchHtml)) !== null) {
        const provider = lsMatch[1];
        const video = lsMatch[2];
        if (provider && video) {
          servers.push({ provider, video });
        }
      }

      // Also support reverse attribute order
      if (servers.length === 0) {
        const reverseRegex =
          /<li[^>]*class=["'][^"']*linkserver[^"']*["'][^>]*data-video=["']([^"']+)["'][^>]*data-provider=["']([^"']+)["']/gi;
        while ((lsMatch = reverseRegex.exec(watchHtml)) !== null) {
          const video = lsMatch[1];
          const provider = lsMatch[2];
          if (provider && video) {
            servers.push({ provider, video });
          }
        }
      }

      if (servers.length === 0) {
        this.logger.warn(`No linkservers found on ${embedUrl}`);
        return [];
      }

      const allSources: DecryptedSource[] = [];

      // 4. Decrypt player from each server
      for (const s of servers) {
        const playerUrl = `https://player.dramavideo.se/?id=${encodeURIComponent(s.video)}&sv=${encodeURIComponent(s.provider)}`;
        this.logger.log(`Fetching player URL: ${playerUrl}`);
        const playerHtml = await axiosGet<string>(playerUrl, {
          headers: {
            ...this.headers,
            Referer: embedUrl,
          },
        });

        if (playerHtml) {
          const sources = this.decryptPayload(playerHtml);
          allSources.push(...sources);
        }
      }

      return allSources;
    } catch (err) {
      this.logger.error(`Error resolving streams from ${episodePageUrl}: ${err}`);
      return [];
    }
  }

  /**
   * Main getStreams implementation conforming to BaseProvider
   */
  async getStreams(
    content: ContentDetail,
    config: UserConfig,
  ): Promise<Stream[]> {
    try {
      const { title, year, season, episode, type } = content;
      if (!title) return [];

      const targetEpisode = episode ?? 1;
      const streamKey = `streams:${type}:${this.name}:${title}:${season ?? 1}:${targetEpisode}`;
      const cached = cache.get(streamKey);
      if (cached) return cached;

      // 1. Search Dramanice
      const searchItems = await this.searchDramanice(title);
      if (searchItems.length === 0) {
        this.logger.log(`No Dramanice results for "${title}"`);
        return [];
      }

      // 2. Fuzzy match title
      const matched = matchTitle(searchItems, title, year, season);
      const targetDrama = matched?.[0] || searchItems[0];
      if (!targetDrama) return [];

      this.logger.log(`Matched drama: ${targetDrama.title} -> ${targetDrama.url}`);

      // 3. Resolve target episode page
      const episodeUrl = await this.getEpisodeUrl(targetDrama.url, targetEpisode);
      if (!episodeUrl) return [];

      // 4. Resolve and decrypt streams
      const rawSources = await this.resolveStreams(episodeUrl, config);
      if (rawSources.length === 0) return [];

      // 5. Wrap streams with MediaFlow-Proxy
      const streams: Stream[] = rawSources.map((src, index) => {
        const quality = src.label || "720p HD";
        const proxyUrl = getMediaflowproxyM3u8Url(src.file, config, {
          Referer: "https://player.dramavideo.se/",
          Origin: "https://player.dramavideo.se",
          "User-Agent": this.headers["User-Agent"] || "Mozilla/5.0",
        });

        const displayTitle = formatStreamTitle(
          `${title} [${quality}]`,
          year,
          season,
          targetEpisode,
        );

        const stream: Stream = {
          name: `${this.displayName}\n${quality}`,
          description: displayTitle,
          url: proxyUrl,
          behaviorHints: {
            notWebReady: false,
            bingeGroup: `${this.displayName}-${quality}`,
            filename: `${title}-E${targetEpisode}-${quality}.m3u8`,
          },
        };
        return stream;
      });

      // Cache streams
      if (streams.length > 0) {
        cache.set(streamKey, streams, TTL_MS.stream);
      }

      return streams;
    } catch (err) {
      this.logger.error(`Failed to get streams for ${content.title}: ${err}`);
      return [];
    }
  }
}
