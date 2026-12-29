import { ContentType, MetaDetail } from "@stremio-addon/sdk";
import { uuidv7 } from "uuidv7";
import {
  getContentByTmdb,
  getContentJoinProviderById,
  getCountProviderContent,
  getProviderContentsById as getMatchContentProvider,
  getProviderContentById,
  upsertContent,
  upsertProviderContent,
} from "../../db/queries.js";
import { getMetaId, Prefix, UserConfig } from "../../lib/manifest.js";
import { ContentDetail, ContentId } from "../../source/meta.js";
import { getPosterUrl } from "../../source/poster/poster.js";
import { Provider } from "../../source/provider.js";
import { tmdb } from "../../source/tmdb.js";
import { TTL_MS } from "../../utils/cache.js";
import { buildReleaseFields, extractTitle, safeParseYear } from "../../utils/format.js";

export interface CatalogPreviewInput {
  provider: Provider;
  externalId: string;
  prefix: Prefix;
  title: string;
  type: ContentType;
  sitePoster: string;
  year?: number;
  tmdbDetail?: ContentDetail | null;
  tmdbIdOverride?: string;
  saveToDb?: boolean;
  isNsfw?: boolean;
  nsfwThumbnail?: string;
  includeBackground?: boolean;
}

class ProviderService {
  static async getProviderContent(id: string) {
    return getProviderContentById(id);
  }

  static async getTotalProviderContent() {
    const count = await getCountProviderContent();
    if (!count) return 0;
    const total = Number(count?.[0]?.count ?? 0);
    return total;
  }

  static async getSameProviderContent(id: string) {
    const dbContentAndProvider = await getMatchContentProvider(id);
    const providerContents = dbContentAndProvider?.providerContent;
    if (
      dbContentAndProvider &&
      providerContents &&
      providerContents.length > 0
    ) {
      return dbContentAndProvider;
    }
    return null;
  }

  static async getContentAndProvider(type: ContentType, contentId: ContentId) {
    const { imdbId, tmdbId, tvdbId, kisskhId, kissbaeId, asiantvId, onetouchtvId } = contentId;
    const hasMetaId = imdbId || tmdbId || tvdbId;
    if (hasMetaId) {
      const dbContentAndProvider = await getContentJoinProviderById(
        type,
        imdbId,
        tmdbId,
        tvdbId,
      );
      const providerContents = dbContentAndProvider?.providerContent;
      if (
        dbContentAndProvider &&
        providerContents &&
        providerContents.length > 0
      ) {
        return dbContentAndProvider;
      }
    }
    const hasProviderId = kisskhId || kissbaeId || asiantvId || onetouchtvId;
    if (hasProviderId) {
      let id: string | null = null;
      if (kisskhId) {
        id = `${Prefix.KISSKH}:${kisskhId}`;
      }
      if (kissbaeId) {
        id = `${Prefix.KISSBAE}:${kissbaeId}`;
      }
      if (asiantvId) {
        id = `${Prefix.ASIANTV}:${asiantvId}`;
      }
      if (onetouchtvId) {
        id = `${Prefix.ONETOUCHTV}:${onetouchtvId}`;
      }
      if (!id) return null;
      const dbContentAndProvider =
        await ProviderService.getSameProviderContent(id);
      const providerContents = dbContentAndProvider?.providerContent;
      if (
        dbContentAndProvider &&
        providerContents &&
        providerContents.length > 0
      ) {
        return dbContentAndProvider;
      }
    }
    return null;
  }

  static async getDbContent(
    type: ContentType,
    contentId: ContentId,
    season: number,
  ) {
    let dbContent: ContentDetail | null = null;
    const { imdbId, tmdbId, tvdbId, kisskhId, kissbaeId, asiantvId, onetouchtvId, mkvdramaId } =
      contentId;
    const id: string | undefined =
      imdbId ??
      tmdbId?.toString() ??
      tvdbId?.toString() ??
      kisskhId ??
      kissbaeId ??
      asiantvId ??
      onetouchtvId ??
      mkvdramaId;
    if (!id) return null;
    const dbContentAndProvider = await ProviderService.getContentAndProvider(
      type,
      contentId,
    );
    if (!dbContentAndProvider) return null;
    const dbProviderContent = dbContentAndProvider.providerContent;
    dbContent = {
      id: id,
      title: dbContentAndProvider.title,
      year: dbContentAndProvider.year,
      type: type,
    };
    if (imdbId) dbContent.imdbId = imdbId;
    if (tmdbId) dbContent.tmdbId = tmdbId;
    if (tvdbId) dbContent.tvdbId = tvdbId;
    if (dbContentAndProvider.imdbId)
      dbContent.imdbId = dbContentAndProvider.imdbId;
    if (dbContentAndProvider.tmdbId)
      dbContent.tmdbId = parseInt(dbContentAndProvider.tmdbId);
    if (dbContentAndProvider.tvdbId)
      dbContent.tvdbId = parseInt(dbContentAndProvider.tvdbId);

    // Set season from the correct provider
    if (kisskhId) {
      dbContent.kisskhId = kisskhId;
      const provider = dbProviderContent.find((providerContent) => {
        return providerContent.externalId === kisskhId;
      });
      if (provider) {
        const extractedTitle = extractTitle(provider.title);
        season = extractedTitle.season ?? 1;
      }
    }
    if (kissbaeId) {
      dbContent.kissbaeId = kissbaeId;
      const provider = dbProviderContent.find((providerContent) => {
        return providerContent.externalId === kissbaeId;
      });
      if (provider) {
        const extractedTitle = extractTitle(provider.title);
        season = extractedTitle.season ?? 1;
      }
    }
    if (asiantvId) {
      dbContent.asiantvId = asiantvId;
      const provider = dbProviderContent.find((providerContent) => {
        return providerContent.externalId === asiantvId;
      });
      if (provider) {
        const extractedTitle = extractTitle(provider.title);
        season = extractedTitle.season ?? 1;
      }
    }
    if (onetouchtvId) {
      dbContent.onetouchtvId = onetouchtvId;
      const provider = dbProviderContent.find((providerContent) => {
        return providerContent.externalId === onetouchtvId;
      });
      if (provider) {
        const extractedTitle = extractTitle(provider.title);
        season = extractedTitle.season ?? 1;
      }
    }
    if (mkvdramaId) {
      dbContent.mkvdramaId = mkvdramaId;
      const provider = dbProviderContent.find((providerContent) => {
        return providerContent.externalId === mkvdramaId;
      });
      if (provider) {
        const extractedTitle = extractTitle(provider.title);
        season = extractedTitle.season ?? 1;
      }
    }
    dbProviderContent.forEach((providerContent) => {
      const extractedTitle = extractTitle(providerContent.title);
      const extractedSeason = extractedTitle.season ?? 1;
      switch (providerContent.provider) {
        case Provider.KISSKH:
          if (!kisskhId && extractedSeason === season) {
            dbContent.kisskhId = providerContent.externalId;
            dbContent.title = providerContent.title;
          }
          break;
        case Provider.KISSBAE:
          if (!kissbaeId && extractedSeason === season) {
            dbContent.kissbaeId = providerContent.externalId;
            dbContent.title = providerContent.title;
          }
          break;
        case Provider.ASIANTV:
          if (!asiantvId && extractedSeason === season) {
            dbContent.asiantvId = providerContent.externalId;
            dbContent.title = providerContent.title;
          }
          break;
        case Provider.ONETOUCHTV:
          if (!onetouchtvId && extractedSeason === season) {
            dbContent.onetouchtvId = providerContent.externalId;
            dbContent.title = providerContent.title;
          }
          break;
        case Provider.MKVDRAMA:
          if (!mkvdramaId && extractedSeason === season) {
            dbContent.mkvdramaId = providerContent.externalId;
            dbContent.title = providerContent.title;
          }
          break;
        default:
          break;
      }
    });
    return dbContent;
  }

  static async buildCatalogPreview(
    input: CatalogPreviewInput,
    config: UserConfig,
  ): Promise<MetaDetail> {
    const {
      provider,
      externalId,
      prefix,
      title,
      type,
      sitePoster,
      year,
      tmdbDetail,
      tmdbIdOverride,
      saveToDb = true,
      isNsfw = false,
      nsfwThumbnail,
      includeBackground = false,
    } = input;

    const providerContentId = `${prefix}:${externalId}`;
    const id = getMetaId(config, providerContentId, tmdbDetail?.imdbId);
    const useNsfwMask = !config.nsfw && isNsfw && Boolean(nsfwThumbnail);

    const resolvedTmdbId = tmdbDetail
      ? (tmdbIdOverride ?? tmdbDetail.tmdbId?.toString() ?? tmdbDetail.id)
      : tmdbIdOverride;
    const metaId = tmdbDetail?.imdbId ?? resolvedTmdbId;

    const posterPromise: Promise<string> = useNsfwMask
      ? Promise.resolve(nsfwThumbnail!)
      : tmdbDetail && metaId
        ? getPosterUrl(
            {
              prefix: tmdbDetail.imdbId ? Prefix.IMDB : Prefix.TMDB,
              id: metaId,
              type,
              fallbackUrl: tmdbDetail.thumbnail || sitePoster,
            },
            config,
          )
        : Promise.resolve(sitePoster);

    const dbPromise = (async () => {
      if (!saveToDb) return;
      try {
        let contentId: string | null = null;
        if (tmdbDetail) {
          const overrideNum = tmdbIdOverride ? Number(tmdbIdOverride) : undefined;
          const detailToSave = tmdbIdOverride
            ? {
                ...tmdbDetail,
                id: tmdbIdOverride,
                ...(overrideNum && Number.isFinite(overrideNum)
                  ? { tmdbId: overrideNum }
                  : {}),
              }
            : tmdbDetail;
          const existing = await getContentByTmdb(detailToSave.id, type);
          if (existing) {
            contentId = existing.id;
          } else {
            contentId = uuidv7();
            await upsertContent(contentId, detailToSave, TTL_MS.content);
          }
        }
        const resolvedYear = safeParseYear(year ?? tmdbDetail?.year);
        await upsertProviderContent({
          id: providerContentId,
          contentId,
          title,
          ttl: null,
          provider,
          externalId,
          image: sitePoster || tmdbDetail?.thumbnail || null,
          year: resolvedYear,
          type,
        });
      } catch {
        // Non-fatal DB cache write failure
      }
    })();

    const [poster] = await Promise.all([posterPromise, dbPromise]);
    const releaseFields = buildReleaseFields(
      title,
      year ?? tmdbDetail?.year,
      tmdbDetail?.releaseDate,
    );
    const meta: MetaDetail = {
      id,
      type,
      name: title,
      poster,
      ...(tmdbDetail?.overview ? { description: tmdbDetail.overview } : {}),
      ...releaseFields,
    };
    if (includeBackground) {
      meta.background = sitePoster;
    }
    if (type === "movie") {
      meta.behaviorHints = {
        defaultVideoId: `${providerContentId}:1:1`,
      };
    }
    return meta;
  }

  static async syncContentAndProvider(
    content: ContentDetail,
    id: string,
    provider: Provider,
  ) {
    const title = content.title;
    const tmdbDetail = await tmdb.searchDetail(content.title, content.type);
    const image = content.thumbnail ?? tmdbDetail?.thumbnail;
    const providerContentId = `${provider}:${id}`;
    if (!tmdbDetail) return;
    const oldContent = await getContentByTmdb(tmdbDetail.id, content.type);
    let contentId = uuidv7();
    if (oldContent) {
      contentId = oldContent.id;
    } else {
      await upsertContent(contentId, tmdbDetail, TTL_MS.content);
    }
    const providerContent = await getProviderContentById(providerContentId);
    if (providerContent) {
      await upsertProviderContent({
        ...providerContent,
        contentId: contentId,
        title: title,
      });
    } else {
      await upsertProviderContent({
        id: providerContentId,
        contentId: contentId,
        title: title,
        ttl: null,
        provider: provider,
        externalId: id.toString(),
        image: image,
        year: content.year,
        type: content.type,
      });
    }
  }
}

export default ProviderService;
