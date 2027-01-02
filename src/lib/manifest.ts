// Docs: https://github.com/Stremio/@stremio-addon/sdk/blob/master/docs/api/responses/manifest.md
import {
  ContentType,
  FullManifestResource,
  Manifest,
  ManifestCatalog,
  ManifestExtra,
} from "@stremio-addon/sdk";
// @ts-ignore - JSON import for package.json
import pkg from "../../package.json" with { type: "json" };
import { Provider } from "../source/provider.js";
import { getOrigin } from "../utils/domain.js";
import { ENV } from "../utils/env.js";

export interface UserConfig {
  catalogs: string[];
  catalog: Provider[];
  stream: Provider[];
  nsfw: boolean;
  info: boolean;
  meta: boolean;
  poster: "rpdb" | "erdb" | "xrdb";
  // Secret
  tbKey: string;
  mfpUrl: string;
  mfpPass: string;
  email: string;
  // Other (not on configure)
  ip: string;
}

export enum Prefix {
  IMDB = "tt",
  TMDB = "tmdb",
  TVDB = "tvdb",
  MERGED = "merged",
  IDRAMA = "idrama",
  KISSKH = "kisskh",
  KISSBAE = "kissbae",
  ASIANTV = "asiantv",
  ONETOUCHTV = "onetouchtv",
  MKVDRAMA = "mkvdrama",
  DRAMANICE = "dramanice",
}

export const defaultCatalogs = [
  `${Prefix.IDRAMA}.series.iDrama`,
  `${Prefix.IDRAMA}.series.Search`,

  `${Prefix.KISSKH}.series.Korean`,
  `${Prefix.KISSKH}.series.Search`,
  `${Prefix.KISSKH}.movie.Search`,

  `${Prefix.KISSBAE}.series.Korean`,
  `${Prefix.KISSBAE}.series.Search`,
  `${Prefix.KISSBAE}.movie.Search`,

  `${Prefix.ASIANTV}.series.Korean`,
  `${Prefix.ASIANTV}.series.Search`,
  `${Prefix.ASIANTV}.movie.Search`,

  `${Prefix.ONETOUCHTV}.series.Korean`,
  `${Prefix.ONETOUCHTV}.series.Search`,

  // `${Prefix.MKVDRAMA}.series.Korean`,
  // `${Prefix.MKVDRAMA}.series.Search`,
];

export const defaultConfig: UserConfig = {
  catalog: [
    Provider.MERGED,
    Provider.KISSKH,
    Provider.KISSBAE,
    Provider.ASIANTV,
    Provider.DRAMANICE,
    // Provider.ONETOUCHTV,
    // Provider.MKVDRAMA
  ],
  stream: [
    Provider.KISSKH,
    Provider.KISSBAE,
    Provider.ASIANTV,
    Provider.DRAMANICE,
    // Provider.ONETOUCHTV,
    // Provider.MKVDRAMA
  ],
  catalogs: defaultCatalogs,
  nsfw: false,
  info: false,
  meta: false,
  poster: "rpdb",
  tbKey: "",
  mfpUrl: "",
  mfpPass: "",
  email: "",
  ip: "",
};

export function getMetaId(
  config: UserConfig,
  providerId: string,
  imdbId?: string | null,
) {
  // When config.meta is false (default), prefer IMDb ID so AIOMetadata handles metadata,
  // and automatically fall back to providerId (handled by YaStream) if no IMDb ID exists.
  return config.meta || !imdbId ? providerId : imdbId;
}

const providerShortName: Record<string, string> = {
  [Prefix.MERGED]: "Merged",
  [Prefix.KISSKH]: "KKH",
  [Prefix.KISSBAE]: "KissBae",
  [Prefix.ASIANTV]: "AsianTV",
  [Prefix.ONETOUCHTV]: "OTTV",
  [Prefix.IDRAMA]: "iDrama",
  [Prefix.MKVDRAMA]: "MKV",
  [Prefix.DRAMANICE]: "DN",
};

function buildCatalogMap(catalogs: string[] = defaultCatalogs) {
  const displayName = ENV.DISPLAY_NAME === "yastream" ? "YS" : ENV.DISPLAY_NAME;
  const manifestCatalogs = catalogs.map((catalogId) => {
    const [prefix, type, name] = catalogId.split(".");
    const extra: ManifestExtra[] =
      name === "Search"
        ? [
            { name: "skip", isRequired: false },
            { name: "search", isRequired: true },
          ]
        : [{ name: "skip", isRequired: false }];
    const providerLabel = (prefix && providerShortName[prefix]) || prefix || "";
    const prettyName =
      name === "HongKong"
        ? "Hong Kong / Cantonese"
        : name === "NSFW"
          ? "NSFW (Foreign)"
          : name === "NSFW_PH"
            ? "NSFW (Filipino)"
            : name;
    const typeLabel =
      type === "movie"
        ? "Movies"
        : type
          ? type.charAt(0).toUpperCase() + type.slice(1)
          : "";
    const labelPart =
      prettyName && providerLabel.toLowerCase() !== prettyName.toLowerCase()
        ? `${providerLabel} ${prettyName}`
        : providerLabel || prettyName || "";
    const catalogName = typeLabel
      ? `[${displayName}] ${labelPart} - ${typeLabel}`
      : `[${displayName}] ${labelPart}`;
    const manifestCatalog: ManifestCatalog = {
      id: catalogId,
      type: type as ContentType,
      name: catalogName,
      extra: extra,
    };
    return manifestCatalog;
  });
  const catalogMap = Object.groupBy(
    manifestCatalogs,
    (item) => (item.id.split(".")[0] || item.id) as Provider,
  );
  return catalogMap;
}

const baseManifest: Manifest = {
  id: "community.yastream",
  contactEmail: "tamthai.de@gmail.com",
  version: pkg.version,
  catalogs: [],
  resources: [],
  logo: `${getOrigin()}/img/yas.png`,
  idPrefixes: [
    Prefix.IMDB,
    Prefix.TMDB,
    Prefix.TVDB,
    Prefix.IDRAMA,
    Prefix.KISSKH,
    Prefix.KISSBAE,
    Prefix.ASIANTV,
    Prefix.ONETOUCHTV,
    Prefix.DRAMANICE,
    // Prefix.MKVDRAMA,
  ],
  types: ["movie", "series"],
  name: pkg.name,
  description: pkg.description,
  behaviorHints: {
    adult: false,
    p2p: false,
    configurable: true,
    configurationRequired: false,
  },
};

let defaultManifest: Manifest | null = null;
export function buildManifest(config?: UserConfig) {
  if (!config && defaultManifest) return defaultManifest;
  config = config || defaultConfig;
  const config64 = btoa(JSON.stringify(config));
  const manifest = { ...baseManifest };
  manifest.resources = [...baseManifest.resources];
  manifest.catalogs = [...baseManifest.catalogs];
  const catalogMap = buildCatalogMap(config.catalogs);
  if (config.catalog && config.catalog.length > 0) {
    manifest.resources.push("catalog");
    const metaResource: FullManifestResource = {
      name: "meta",
      types: ["movie", "series"],
      idPrefixes: [
        Prefix.IDRAMA,
        Prefix.KISSKH,
        Prefix.KISSBAE,
        Prefix.ASIANTV,
        Prefix.ONETOUCHTV,
        Prefix.DRAMANICE,
        // Prefix.MKVDRAMA,
      ],
    };
    manifest.resources.push(metaResource);
    config.catalog.forEach((provider) => {
      const catalog = catalogMap[provider.toLowerCase() as Provider];
      if (catalog) {
        manifest.catalogs.push(...catalog);
      }
    });
  }

  if (config.stream && config.stream.length > 0) {
    manifest.resources.push("stream");
    manifest.resources.push("subtitles");
  }

  if (config === defaultConfig) {
    defaultManifest = structuredClone(manifest);
    return defaultManifest;
  }
  manifest.config = [{ key: "config", type: "text", default: config64 }];
  return manifest;
}
