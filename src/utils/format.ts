import { ENV } from "./env.js";
import { toQuality, StreamInfo } from "./info.js";

export function formatStreamTitle(
  title: string,
  year?: number,
  season?: number,
  episode?: number,
  info?: StreamInfo,
) {
  let titleWithYear = `${title} ${year}`;
  if (year) {
    titleWithYear = title.includes(year.toString()) ? title : titleWithYear;
  }

  const displayHours = info?.hours ? `${info.hours} hours` : "";
  const displayMinutes = info?.minutes ? `${info.minutes} minutes` : "";
  const displayTime = `${displayHours} ${displayMinutes}`.trim();
  const displaySize = info?.size ? `${info.size.toFixed(2)} GB | ` : "";
  const displayResolution = info?.resolution ? toQuality(info?.resolution) : "";
  const displaySizeResolution = `${displaySize}${displayResolution}`.trim();

  const formatTitle = season
    ? `${title} S${season.toString().padStart(2, "0")}E${episode?.toString().padStart(2, "0")}`
    : titleWithYear;
  const fullTitle = [formatTitle, displayTime, displaySizeResolution]
    .filter((item) => item.trim().length > 0)
    .join("\n");
  const titleInfo = info ? fullTitle : formatTitle;
  return titleInfo;
}

const YEAR_SYNTAX_REGEX = /\s*\((\d{4})\)\s*/g;
export function extractTitle(rawTitle: string) {
  if (!rawTitle) return { title: "", year: undefined, season: undefined };
  let year: number | undefined;
  const cleanTitle = rawTitle
    .replace(YEAR_SYNTAX_REGEX, (match, yearGroup) => {
      year = parseInt(yearGroup);
      return ""; // Remove the syntax from the title
    })
    .trim();
  const { title, season } = extractSeason(cleanTitle);
  return { title: title, year: year, season: season };
}

export function extractSeason(rawTitle: string) {
  // title: Heart Signal Season 5
  if (!rawTitle) return { title: "", season: undefined };
  let season: number | undefined;
  const cleanTitle = rawTitle
    .replace(/Season\s+(\d+)/, (match, seasonGroup) => {
      season = parseInt(seasonGroup);
      return "";
    })
    .trim();
  return { title: cleanTitle, season: season };
}

export function normalize(str: string) {
  for (const matchIgnore of ENV.MATCH_IGNORES) {
    str = str.toLowerCase().replace(matchIgnore, "");
  }
  return str
    .toLowerCase()
    .replace(/(\d+)(st|nd|rd|th)/g, "$1") // fix 2nd season -> 2 season
    .replace(/[\u2018\u2019\u00b4\u201a]/g, "'") // fix quotes
    .replace(/[^a-z0-9\s']/g, " ") // only character, space and quote
    .replace(/\s+/g, " ") // no extra spaces
    .trim();
}

const REQUIRED_QUERY_URLS = [
  "mixdrop",
  "dramacool",
  "dood",
  "masuketin",
  "hitv.ltd",
  "hdnts=",
  "token=",
  "expires=",
  "signature=",
];
export function cleanUrl(url: string) {
  if (!url) return "";
  url = url.replace(/[\x00-\x1F\x7F]/g, "").trim();
  // preserve query string for hosts/tokens that require signed query params
  if (REQUIRED_QUERY_URLS.some((queryUrl) => url.includes(queryUrl))) {
    return url;
  }
  url = url.replace(/\?.*$/, "");
  return url;
}

export function parseOrigin(url: string) {
  const hostname = new URL(url).origin;
  return hostname;
}

export function safeParseYear(
  value: number | string | undefined | null,
  fallbackYear = new Date().getUTCFullYear(),
): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 1900 && value <= 2100) {
    return Math.trunc(value);
  }
  if (typeof value === "string") {
    const match = /\b(19\d{2}|20\d{2}|2100)\b/.exec(value);
    if (match?.[1]) return Number.parseInt(match[1], 10);
  }
  return fallbackYear;
}

export function extractYearFromTitle(title?: string | null): number | undefined {
  if (!title) return undefined;
  const bracketed = /[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]/.exec(title);
  if (bracketed?.[1]) return Number.parseInt(bracketed[1], 10);
  const bare = /\b(19\d{2}|20\d{2})\b/.exec(title);
  if (bare?.[1]) return Number.parseInt(bare[1], 10);
  return undefined;
}

export function buildReleaseFields(
  title?: string | null,
  year?: number | string | null,
  releaseDate?: string | null,
): { releaseInfo?: string; released?: string } {
  const bracketedTitleYear = title
    ? (() => {
        const m = /[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]/.exec(title);
        return m?.[1] ? Number.parseInt(m[1], 10) : undefined;
      })()
    : undefined;

  // 1. Exact release date (e.g. TMDB "YYYY-MM-DD" or ISO string),
  //    unless the title explicitly declares a different bracketed year (e.g. KissKH upload date 2026 vs "(2020)")
  if (releaseDate && typeof releaseDate === "string") {
    const trimmed = releaseDate.trim();
    if (trimmed) {
      const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
        ? `${trimmed}T00:00:00.000Z`
        : trimmed;
      const parsed = new Date(normalized);
      if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getUTCFullYear();
        if (y >= 1900 && y <= 2100 && (!bracketedTitleYear || Math.abs(y - bracketedTitleYear) <= 1)) {
          return {
            releaseInfo: String(y),
            released: parsed.toISOString(),
          };
        }
      }
    }
  }

  // 2. Bracketed title year overrides mismatched provider upload years
  if (bracketedTitleYear) {
    return {
      releaseInfo: String(bracketedTitleYear),
      released: `${bracketedTitleYear}-01-01T00:00:00.000Z`,
    };
  }

  // 2. Explicit year from TMDB or provider
  let validYear: number | undefined;
  if (typeof year === "number" && Number.isFinite(year) && year >= 1900 && year <= 2100) {
    validYear = Math.trunc(year);
  } else if (typeof year === "string") {
    const match = /\b(19\d{2}|20\d{2})\b/.exec(year);
    if (match?.[1]) validYear = Number.parseInt(match[1], 10);
  }

  // 3. Fallback: extract year from title if no release info was found
  if (!validYear) {
    validYear = extractYearFromTitle(title);
  }

  if (validYear) {
    return {
      releaseInfo: String(validYear),
      released: `${validYear}-01-01T00:00:00.000Z`,
    };
  }

  return {};
}

type ReleaseMetaLike = {
  id: string;
  name: string;
  released?: string;
  releaseInfo?: string;
  poster?: string;
};

function getReleaseTimestamp(item: ReleaseMetaLike): number {
  if (item.released) {
    const ts = Date.parse(item.released);
    if (!Number.isNaN(ts)) return ts;
  }
  if (item.releaseInfo) {
    const match = /\b(19\d{2}|20\d{2})\b/.exec(item.releaseInfo);
    if (match?.[1]) {
      return Date.UTC(Number.parseInt(match[1], 10), 0, 1);
    }
  }
  return Number.NEGATIVE_INFINITY;
}

export function sortMetasByReleaseDate<T extends { id: string; name: string }>(
  metas: T[],
): T[] {
  return [...metas].sort(
    (a, b) =>
      getReleaseTimestamp(b as ReleaseMetaLike) -
      getReleaseTimestamp(a as ReleaseMetaLike),
  );
}

function isExactReleaseDate(released?: string): boolean {
  if (!released) return false;
  return !released.endsWith("-01-01T00:00:00.000Z");
}

function metaQualityScore(item: ReleaseMetaLike): number {
  let score = 0;
  if (item.id.startsWith("tt")) score += 4;
  if (isExactReleaseDate(item.released)) score += 2;
  else if (item.released) score += 1;
  if (item.poster) score += 1;
  return score;
}

export function deduplicateMetas<T extends { id: string; name: string }>(
  metas: T[],
): T[] {
  const results: T[] = [];
  const keyToIndex = new Map<string, number>();

  for (const item of metas) {
    const m = item as ReleaseMetaLike;
    const keys: string[] = [];
    if (m.id.startsWith("tt")) {
      keys.push(`imdb:${m.id.toLowerCase()}`);
    } else {
      keys.push(`id:${m.id.toLowerCase()}`);
    }

    const strippedName = m.name
      .replace(/\s*\((?:Cantonese|Mandarin|Dub|Sub|Eng\s*Sub|粵|國)[^)]*\)\s*/gi, " ")
      .trim();
    const { title: baseTitle, year: titleYear } = extractTitle(strippedName);
    const normTitle = normalize(baseTitle || strippedName);
    const yearStr =
      m.releaseInfo?.match(/\b(19\d{2}|20\d{2})\b/)?.[1] ||
      (titleYear ? String(titleYear) : "");

    if (normTitle) {
      keys.push(`title:${normTitle}:${yearStr}`);
      if (!yearStr) {
        keys.push(`titleonly:${normTitle}`);
      }
    }

    let existingIdx: number | undefined;
    for (const k of keys) {
      const idx = keyToIndex.get(k);
      if (idx !== undefined) {
        existingIdx = idx;
        break;
      }
    }

    if (existingIdx === undefined) {
      const newIdx = results.length;
      results.push(item);
      for (const k of keys) keyToIndex.set(k, newIdx);
    } else {
      const existing = results[existingIdx]! as ReleaseMetaLike;
      if (metaQualityScore(m) > metaQualityScore(existing)) {
        results[existingIdx] = item;
      }
      for (const k of keys) keyToIndex.set(k, existingIdx);
    }
  }

  return results;
}

const PROVIDER_LABELS: Record<string, string> = {
  kisskh: "KissKH",
  kissbae: "KissBae",
  asiantv: "AsianTV",
  onetouchtv: "OneTouchTV",
  dramanice: "DramaNice",
  mkvdrama: "MKVDrama",
  idrama: "iDrama",
  kkphim: "KKPhim",
};

const PROVIDER_PRIORITY: Record<string, number> = {
  onetouchtv: 2,
  dramanice: 3,
  kisskh: 4,
  kissbae: 5,
  asiantv: 6,
  idrama: 7,
  mkvdrama: 8,
  kkphim: 9,
};

export interface StreamFormatContext {
  title?: string;
  year?: number;
  season?: number;
  episode?: number;
  type?: string;
}

export function getStreamSortPriority(
  stream: { name?: string },
  providerName: string,
): number {
  const rawName = stream.name ?? "";
  if (rawName.includes("[TB+]") || rawName.includes("TB+")) return 1;
  if (rawName.includes("[TB]") || rawName.includes("⏳")) return 9;
  return PROVIDER_PRIORITY[providerName] ?? 10;
}

export function formatYaStream<
  T extends {
    name?: string | undefined;
    description?: string | undefined;
    url?: string | undefined;
    externalUrl?: string | undefined;
    behaviorHints?: object | undefined;
  },
>(stream: T, providerName: string, content: StreamFormatContext): T {
  // Leave rate-limit / external notice items untouched
  if (stream.externalUrl || !stream.url) return stream;

  const rawName = stream.name ?? "";
  const rawDesc = stream.description ?? "";
  const label = PROVIDER_LABELS[providerName] ?? providerName;
  const isProxied = stream.url.includes("/proxy/");
  const isTbCached = rawName.includes("[TB+]");
  const isTbUncached = !isTbCached && rawName.includes("[TB]");

  // Extract optional hoster/quality from existing name lines (e.g. "YS\ndramanice\n720p HD" or "[TB+] YS\nmkvdrama\ngofile")
  const nameLines = rawName
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const extraTag =
    nameLines.length >= 3
      ? nameLines[nameLines.length - 1]
      : nameLines.find((l) => /\b(2160p|1440p|1080p|720p|480p|4K|HD|SD)\b/i.test(l));

  // Extract optional resolution / size / duration from existing description
  const resMatch =
    (extraTag && extraTag.match(/\b(2160p|1440p|1080p|720p|480p|4K)\b/i)?.[1]) ||
    rawDesc.match(/\b(2160p|1440p|1080p|720p|480p|4K)\b/i)?.[1];
  const sizeMatch = rawDesc.match(/\b(\d+(?:\.\d+)?\s*(?:GB|MB))\b/i)?.[1];
  const durMatch = rawDesc.match(/\b(\d+\s*hours?(?:\s*\d+\s*minutes?)?|\d+\s*minutes?)\b/i)?.[1];
  const hosterTag =
    extraTag && !/\b(2160p|1440p|1080p|720p|480p|4K|HD|SD)\b/i.test(extraTag)
      ? extraTag
      : undefined;

  const toSmallCaps = (s: string) => {
    const map: Record<string, string> = {
      a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ғ", g: "ɢ", h: "ʜ",
      i: "ɪ", j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ",
      q: "ǫ", r: "ʀ", s: "s", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x",
      y: "ʏ", z: "ᴢ",
    };
    return s.toLowerCase().replace(/[a-z]/g, (ch) => map[ch] ?? ch);
  };

  // Build monochrome minimalist left-column name matching AIOStreams custom formatter
  const resText = resMatch
    ? resMatch.toLowerCase().replace("2160p", "4K").replace("4k", "4K")
    : "HLS";

  let prefix = "";
  if (isTbCached) prefix = "✦ ";
  else if (isTbUncached) prefix = "✧ ";
  if (isProxied) prefix += "⇋ ";

  const serviceSuffix = isTbCached || isTbUncached ? " · TB" : "";
  const topLine = `${prefix}${resText}${serviceSuffix}`;
  const formattedName = sizeMatch ? `${topLine}\n${sizeMatch}` : topLine;

  // Build monochrome minimalist right-column description
  const cleanTitle = (content.title || rawDesc.split("\n")[0] || "Stream").trim();
  const shortTitle =
    cleanTitle.length > 32 ? `${cleanTitle.slice(0, 31)}…` : cleanTitle;

  const isSeries = content.type === "series" || (content.type !== "movie" && Boolean(content.season));
  const titleHasYear = content.year ? cleanTitle.includes(String(content.year)) : false;
  const epTag = isSeries
    ? `(S${String(content.season ?? 1).padStart(2, "0")}E${String(content.episode ?? 1).padStart(2, "0")})`
    : content.year && !titleHasYear
      ? `(${content.year})`
      : "";

  const titleLine = epTag ? `📽 ${shortTitle} ${epTag}` : `📽 ${shortTitle}`;
  const metaParts = [
    "｢ʏᴀsᴛʀᴇᴀᴍ｣",
    "ʜᴛᴛᴘ",
    toSmallCaps(label),
    ...(hosterTag ? [toSmallCaps(hosterTag)] : []),
  ];
  const metaLine = metaParts.join(" · ");

  const pttEp = isSeries
    ? `S${String(content.season ?? 1).padStart(2, "0")}E${String(content.episode ?? 1).padStart(2, "0")}`
    : content.year && !titleHasYear
      ? `(${content.year})`
      : "";
  const pttRes = resMatch ? resMatch.toLowerCase().replace("4k", "2160p") : "1080p";
  const pttGroup = label.replace(/[^A-Za-z0-9]/g, "");
  const pttFilename = [cleanTitle, pttEp, pttRes, "WEB-DL", "H.264", "AAC"]
    .filter(Boolean)
    .join(" ") + `-${pttGroup}`;

  return {
    ...stream,
    name: formattedName,
    description: `${titleLine}\n${metaLine}`,
    behaviorHints: {
      ...(stream.behaviorHints ?? {}),
      filename: pttFilename,
    },
  };
}
