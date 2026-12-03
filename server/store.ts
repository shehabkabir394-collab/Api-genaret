import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AdminEndpoint, ApiKeyRecord, RequestLogEntry } from '../src/types/api.ts';

export interface StoredAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface StoredApiKey extends ApiKeyRecord {
  keyHash: string;
}

export interface StoreData {
  adminCredential: StoredAdminCredential | null;
  endpoints: AdminEndpoint[];
  apiKeys: StoredApiKey[];
  logs: RequestLogEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const SEED_ENDPOINTS: AdminEndpoint[] = [
  {
    id: 'ep-mb-home',
    name: 'MovieBox Home Feed',
    slug: 'home',
    method: 'GET',
    category: 'MovieBox Core',
    description: 'Fetches banners, shelves, OTT platforms, short TV, and coming soon lists.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-home',
    sourceCode: `// Native handler: mb-home\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/home?host=movie-box.co`,
    parameters: [
      {
        name: 'host',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'movie-box.co',
        description: 'MovieBox host parameter (default: movie-box.co).',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language (en, hi, bn, ar, fr, id, ur).',
      },
    ],
    exampleResponse: JSON.stringify(
      { code: 0, message: 'ok', data: { operatingList: [], platformList: [] } },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
  },
  {
    id: 'ep-mb-search',
    name: 'MovieBox Search',
    slug: 'search',
    method: 'GET',
    category: 'MovieBox Core',
    description: 'Searches movies, TV series, anime, K-Drama, Bangla, and Hindi titles (supports GET or POST).',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-search',
    sourceCode: `// Native handler: mb-search\n// POST https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/search`,
    parameters: [
      {
        name: 'q',
        location: 'query',
        type: 'string',
        required: true,
        defaultValue: 'Inception',
        description: 'Search keyword (or use ?keyword=).',
      },
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number (default: 1).',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '24',
        description: 'Results per page (default: 24).',
      },
      {
        name: 'subjectType',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '0',
        description: '0=All, 1=Movie, 2=TV Series, 6=Anime, 7=Short Drama.',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify(
      { code: 0, message: 'ok', data: { items: [], pager: { page: 1, perPage: 24 } } },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:01:00.000Z',
    updatedAt: '2026-12-03T10:01:00.000Z',
  },
  {
    id: 'ep-mb-suggest',
    name: 'MovieBox Search Auto-Suggest',
    slug: 'suggest',
    method: 'GET',
    category: 'MovieBox Core',
    description: 'Returns live autocomplete search suggestions for a keyword.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-suggest',
    sourceCode: `// Native handler: mb-suggest\n// POST https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/search-suggest`,
    parameters: [
      {
        name: 'q',
        location: 'query',
        type: 'string',
        required: true,
        defaultValue: 'Squid',
        description: 'Partial search keyword.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '10',
        description: 'Max suggestions (default: 10).',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { items: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:02:00.000Z',
    updatedAt: '2026-12-03T10:02:00.000Z',
  },
  {
    id: 'ep-mb-hot-search',
    name: 'Hot / Everyone Searching',
    slug: 'hot-search',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Fetches popular and currently trending search keywords.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-hot-search',
    sourceCode: `// Native handler: mb-hot-search\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/everyone-search`,
    parameters: [
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { everyoneSearch: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:03:00.000Z',
    updatedAt: '2026-12-03T10:03:00.000Z',
  },
  {
    id: 'ep-mb-trending',
    name: 'Global Trending Now',
    slug: 'trending',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Fetches globally trending movies and series with pagination.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-trending',
    sourceCode: `// Native handler: mb-trending\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/trending`,
    parameters: [
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '28',
        description: 'Items per page (default: 28).',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { subjectList: [], pager: {} } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:04:00.000Z',
    updatedAt: '2026-12-03T10:04:00.000Z',
  },
  {
    id: 'ep-mb-ranking',
    name: 'Official Ranking List / Top Charts',
    slug: 'ranking',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Fetches curated top chart ranking lists by ranking ID.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-ranking',
    sourceCode: `// Native handler: mb-ranking\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/ranking-list/content`,
    parameters: [
      {
        name: 'id',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '872031290915189720',
        description: 'Ranking list ID.',
      },
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '20',
        description: 'Items per page.',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { title: '', subjectList: [], pager: {} } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:05:00.000Z',
    updatedAt: '2026-12-03T10:05:00.000Z',
  },
  {
    id: 'ep-mb-filter',
    name: 'Browse & Filter Catalog',
    slug: 'filter',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Filters catalog by channel/category, genre, country, year, and sort order (supports GET or POST).',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-filter',
    sourceCode: `// Native handler: mb-filter\n// POST https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/filter`,
    parameters: [
      {
        name: 'channelId',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '1',
        description: '1=Movie, 2=TV Series, 6=Anime, 7=Short Drama (or movies/series/anime).',
      },
      {
        name: 'genre',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'Action',
        description: 'Genre filter (e.g. Action, Drama, Comedy).',
      },
      {
        name: 'country',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'India',
        description: 'Country filter (e.g. India, United States, Korea).',
      },
      {
        name: 'year',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '2026',
        description: 'Release year.',
      },
      {
        name: 'sort',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'ForYou',
        description: 'ForYou | Hottest | Latest | Rating.',
      },
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '24',
        description: 'Items per page.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { items: [], pager: {} } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:06:00.000Z',
    updatedAt: '2026-12-03T10:06:00.000Z',
  },
  {
    id: 'ep-mb-filter-options',
    name: 'Filter Options Tree',
    slug: 'filter-options',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Returns all available channels, genres, countries, and release years.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-filter-options',
    sourceCode: `// Native handler: mb-filter-options\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/filter`,
    parameters: [
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { channelList: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:07:00.000Z',
    updatedAt: '2026-12-03T10:07:00.000Z',
  },
  {
    id: 'ep-mb-platform',
    name: 'OTT Platform Playlist',
    slug: 'platform',
    method: 'GET',
    category: 'MovieBox OTT',
    description: 'Fetches OTT platform playlists (Netflix, PrimeVideo, Disney, Hoichoi, Zee5, etc.; perPage max 6).',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-platform',
    sourceCode: `// Native handler: mb-platform\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/platform/play-list`,
    parameters: [
      {
        name: 'platform',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'Netflix',
        description: 'Netflix | PrimeVideo | Disney | AppleTV | Viu | Hulu | Zee5 | Vivamax | Hoichoi | Showmax.',
      },
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '6',
        description: 'Max 6 per page (enforced by upstream).',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { monthList: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:08:00.000Z',
    updatedAt: '2026-12-03T10:08:00.000Z',
  },
  {
    id: 'ep-mb-details',
    name: 'Movie / Series Full Details',
    slug: 'details',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches full metadata, seasons, episodes, cast, dubs, and trailers by title OR subjectId + detailPath.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-details',
    sourceCode: `// Native handler: mb-details\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/detail`,
    parameters: [
      {
        name: 'title',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'Inception',
        description: 'Title to auto-resolve (optional if subjectId is supplied).',
      },
      {
        name: 'subjectId',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct MovieBox subjectId.',
      },
      {
        name: 'detailPath',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct detailPath slug.',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { subject: {}, stars: [], dubs: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:09:00.000Z',
    updatedAt: '2026-12-03T10:09:00.000Z',
  },
  {
    id: 'ep-mb-stream',
    name: 'Direct MP4 Play Streams',
    slug: 'stream',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches direct MP4 play URLs (360p-1080p) by title OR subjectId + detailPath, with episode support.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-stream',
    sourceCode: `// Native handler: mb-stream\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/play`,
    parameters: [
      {
        name: 'title',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'Inception',
        description: 'Title to auto-resolve (optional if subjectId is supplied).',
      },
      {
        name: 'subjectId',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct MovieBox subjectId.',
      },
      {
        name: 'detailPath',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct detailPath slug.',
      },
      {
        name: 'se',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '0',
        description: 'Season number (0 for movies, >=1 for series).',
      },
      {
        name: 'ep',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '0',
        description: 'Episode number (0 for movies, >=1 for series).',
      },
    ],
    exampleResponse: JSON.stringify(
      { code: 0, message: 'ok', data: { streams: [] }, playbackHeaders: { Referer: 'https://movie-box.co/' } },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:10:00.000Z',
    updatedAt: '2026-12-03T10:10:00.000Z',
  },
  {
    id: 'ep-mb-captions',
    name: 'Subtitles & Captions (.srt)',
    slug: 'captions',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches official subtitle files (.srt) for a stream by subjectId + streamId OR title.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-captions',
    sourceCode: `// Native handler: mb-captions\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/caption`,
    parameters: [
      {
        name: 'title',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'Inception',
        description: 'Title to auto-resolve subjectId & first streamId.',
      },
      {
        name: 'subjectId',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct subjectId.',
      },
      {
        name: 'streamId',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct stream ID from /api/v1/stream.',
      },
      {
        name: 'detailPath',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Optional detailPath slug.',
      },
      {
        name: 'format',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'MP4',
        description: 'Stream format (default: MP4).',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { captions: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:11:00.000Z',
    updatedAt: '2026-12-03T10:11:00.000Z',
  },
  {
    id: 'ep-mb-related',
    name: 'Related & Similar Movies',
    slug: 'related',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches recommended similar movies and series for a given subjectId or title.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-related',
    sourceCode: `// Native handler: mb-related\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/detail-rec`,
    parameters: [
      {
        name: 'title',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'Inception',
        description: 'Title to auto-resolve (optional if subjectId is supplied).',
      },
      {
        name: 'subjectId',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct MovieBox subjectId.',
      },
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '18',
        description: 'Items per page.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { items: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:12:00.000Z',
    updatedAt: '2026-12-03T10:12:00.000Z',
  },
  {
    id: 'ep-mb-comments',
    name: 'User Comments & Reviews',
    slug: 'comments',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches user comments and community reviews for a title or subjectId.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-comments',
    sourceCode: `// Native handler: mb-comments\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/post/list/subject`,
    parameters: [
      {
        name: 'title',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'Inception',
        description: 'Title to auto-resolve (optional if subjectId is supplied).',
      },
      {
        name: 'subjectId',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Direct MovieBox subjectId.',
      },
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '0',
        description: 'Page index (starts at 0).',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '20',
        description: 'Comments per page.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { postList: [], pager: {} } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:13:00.000Z',
    updatedAt: '2026-12-03T10:13:00.000Z',
  },
  {
    id: 'ep-mb-staff',
    name: 'Actor & Director Filmography',
    slug: 'staff',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches actor/director bio info and full filmography credits by staffId.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-staff',
    sourceCode: `// Native handler: mb-staff\n// GET /staff/subject-list & /staff/staff-related`,
    parameters: [
      {
        name: 'staffId',
        location: 'query',
        type: 'string',
        required: true,
        defaultValue: '3272684782454465152',
        description: 'Staff ID from details stars[].',
      },
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '24',
        description: 'Items per page.',
      },
      {
        name: 'type',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'both',
        description: 'both | list | info.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', staffInfo: {}, filmography: {} }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:14:00.000Z',
    updatedAt: '2026-12-03T10:14:00.000Z',
  },
  {
    id: 'ep-mb-upcoming',
    name: 'Upcoming / Coming Soon Calendar',
    slug: 'upcoming',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Lists upcoming releases and scheduled coming soon titles.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-upcoming',
    sourceCode: `// Native handler: mb-upcoming\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/upcoming-subject-list`,
    parameters: [
      {
        name: 'page',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '1',
        description: 'Page number.',
      },
      {
        name: 'perPage',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '24',
        description: 'Items per page.',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { items: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:15:00.000Z',
    updatedAt: '2026-12-03T10:15:00.000Z',
  },
  {
    id: 'ep-mb-bottom-tabs',
    name: 'Bottom Tabs Config',
    slug: 'bottom-tabs',
    method: 'GET',
    category: 'MovieBox Utility',
    description: 'Fetches navigation bottom tab configuration from MovieBox.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-bottom-tabs',
    sourceCode: `// Native handler: mb-bottom-tabs\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/tab/get-bottom-tab-list`,
    parameters: [
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { bottomTabs: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:16:00.000Z',
    updatedAt: '2026-12-03T10:16:00.000Z',
  },
  {
    id: 'ep-mb-sports-matches',
    name: 'Live Sports & Football Matches',
    slug: 'sports/matches',
    method: 'GET',
    category: 'MovieBox Sports',
    description: 'Fetches live football and sports match streams from h5-sport-api.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-sports-matches',
    sourceCode: `// Native handler: mb-sports-matches\n// GET https://h5-sport-api.aoneroom.com/wefeed-h5api-bff/live/match-list-v5`,
    parameters: [
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: { hasMore: false, list: [] } }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:17:00.000Z',
    updatedAt: '2026-12-03T10:17:00.000Z',
  },
  {
    id: 'ep-mb-sports-leagues',
    name: 'Sports Leagues Tabs',
    slug: 'sports/leagues',
    method: 'GET',
    category: 'MovieBox Sports',
    description: 'Fetches available live sports leagues and competition tabs.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-sports-leagues',
    sourceCode: `// Native handler: mb-sports-leagues\n// GET https://h5-sport-api.aoneroom.com/wefeed-h5api-bff/live/league-tab`,
    parameters: [
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: {} }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:18:00.000Z',
    updatedAt: '2026-12-03T10:18:00.000Z',
  },
  {
    id: 'ep-mb-app-info',
    name: 'Latest App Packages (APK Info)',
    slug: 'app-info',
    method: 'GET',
    category: 'MovieBox Utility',
    description: 'Fetches latest MovieBox Android APK release version and package info.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-app-info',
    sourceCode: `// Native handler: mb-app-info\n// GET https://h5-api.aoneroom.com/wefeed-h5api-bff/app/get-latest-app-pkgs`,
    parameters: [
      {
        name: 'appName',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'moviebox',
        description: 'App package identifier (default: moviebox).',
      },
      {
        name: 'lang',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'en',
        description: 'Request language.',
      },
    ],
    exampleResponse: JSON.stringify({ code: 0, message: 'ok', data: {} }, null, 2),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:19:00.000Z',
    updatedAt: '2026-12-03T10:19:00.000Z',
  },
  {
    id: 'ep-mb-status',
    name: 'Gateway & Upstream Status',
    slug: 'status',
    method: 'GET',
    category: 'MovieBox Utility',
    description: 'Public health and upstream host status check for the MovieBox gateway.',
    authRequired: false,
    mode: 'native',
    nativeHandlerId: 'mb-status',
    sourceCode: `// Native handler: mb-status\n// Returns gateway status and configured MovieBox upstream hosts`,
    parameters: [],
    exampleResponse: JSON.stringify(
      { ok: true, service: 'RouteGate MovieBox API Gateway', upstreams: {} },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:20:00.000Z',
    updatedAt: '2026-12-03T10:20:00.000Z',
  },

  // Built-in developer utility endpoints
  {
    id: 'ep-text-analyze',
    name: 'Text Analyzer & Slugify',
    slug: 'text-analyze',
    method: 'GET',
    category: 'Text & NLP',
    description: 'Calculates word count, character totals, reading time, URL slug, and top keywords.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'text-analyze',
    sourceCode: `// Built-in native handler: text-analyze
async function handler(req) {
  const text = req.query.text || '';
  const words = text.trim().split(/\\s+/).filter(Boolean);
  return {
    wordCount: words.length,
    characters: text.length,
    estimatedReadSeconds: Math.max(1, Math.round((words.length / 200) * 60))
  };
}`,
    parameters: [
      {
        name: 'text',
        location: 'query',
        type: 'string',
        required: true,
        defaultValue: 'RouteGate powers fast developer API endpoints with built-in key authentication.',
        description: 'Input text string to analyze.',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        characters: 78,
        charactersNoSpaces: 68,
        wordCount: 11,
        sentenceCount: 1,
        estimatedReadSeconds: 3,
        slug: 'routegate-powers-fast-developer-api-endpoints-with-built-in-key',
        topKeywords: [{ word: 'routegate', count: 1 }],
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'ep-uuid-batch',
    name: 'UUID & Token Batch Generator',
    slug: 'uuid-batch',
    method: 'GET',
    category: 'Security & Crypto',
    description: 'Generates up to 50 cryptographically secure UUID v4 identifiers or 32-char hex tokens.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'uuid-batch',
    sourceCode: `// Built-in native handler: uuid-batch
async function handler(req, helpers) {
  const count = Math.min(Number(req.query.count || 5), 50);
  return {
    count,
    items: Array.from({ length: count }, () => helpers.uuid())
  };
}`,
    parameters: [
      {
        name: 'count',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '5',
        description: 'Number of identifiers to generate (1 to 50).',
      },
      {
        name: 'format',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'uuid',
        description: 'Output format: uuid or hex.',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        count: 2,
        format: 'uuid',
        generatedAt: '2026-12-03T10:00:00.000Z',
        items: ['550e8400-e29b-41d4-a716-446655440000', '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d'],
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:05:00.000Z',
    updatedAt: '2026-12-01T09:05:00.000Z',
  },
  {
    id: 'ep-json-validate',
    name: 'JSON Inspector & Minifier',
    slug: 'json-validate',
    method: 'POST',
    category: 'Developer Tools',
    description: 'Validates JSON payloads, computes key counts and nesting depth, and returns minified output.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'json-validate',
    sourceCode: `// Built-in native handler: json-validate
async function handler(req) {
  const serialized = JSON.stringify(req.body);
  return { valid: true, byteLength: serialized.length, minified: serialized };
}`,
    parameters: [],
    exampleBody: JSON.stringify(
      {
        service: 'routegate',
        region: 'asia-east1',
        endpoints: ['text-analyze', 'uuid-batch'],
        active: true,
      },
      null,
      2,
    ),
    exampleResponse: JSON.stringify(
      {
        valid: true,
        byteLength: 88,
        totalKeys: 4,
        maxDepth: 3,
        minified: '{"service":"routegate","region":"asia-east1","endpoints":["text-analyze","uuid-batch"],"active":true}',
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:10:00.000Z',
    updatedAt: '2026-12-01T09:10:00.000Z',
  },
  {
    id: 'ep-hash-digest',
    name: 'Cryptographic Hash Digest',
    slug: 'hash-digest',
    method: 'GET',
    category: 'Security & Crypto',
    description: 'Computes SHA-256, SHA-512, SHA-1, or MD5 digests for any string input.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'hash-digest',
    sourceCode: `// Built-in native handler: hash-digest
async function handler(req, helpers) {
  return {
    algorithm: 'sha256',
    digest: helpers.sha256(req.query.input || '')
  };
}`,
    parameters: [
      {
        name: 'input',
        location: 'query',
        type: 'string',
        required: true,
        defaultValue: 'hello-routegate',
        description: 'Plaintext string to hash.',
      },
      {
        name: 'algorithm',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'sha256',
        description: 'Hash algorithm (sha256, sha512, sha1, md5).',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        algorithm: 'sha256',
        inputLength: 15,
        digest: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:15:00.000Z',
    updatedAt: '2026-12-01T09:15:00.000Z',
  },
  {
    id: 'ep-timestamp-convert',
    name: 'Unix & ISO Timestamp Converter',
    slug: 'timestamp-convert',
    method: 'GET',
    category: 'Utilities',
    description: 'Normalizes Unix seconds, milliseconds, or ISO-8601 dates into standard time formats.',
    authRequired: false,
    mode: 'native',
    nativeHandlerId: 'timestamp-convert',
    sourceCode: `// Built-in native handler: timestamp-convert
async function handler(req) {
  const date = req.query.value ? new Date(req.query.value) : new Date();
  return { iso8601: date.toISOString(), unixSeconds: Math.floor(date.getTime() / 1000) };
}`,
    parameters: [
      {
        name: 'value',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Optional Unix seconds, milliseconds, or ISO date. Defaults to current server time.',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        iso8601: '2026-12-03T10:20:00.000Z',
        unixSeconds: 1796293200,
        unixMilliseconds: 1796293200000,
        utcString: 'Thu, 03 Dec 2026 10:20:00 GMT',
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:20:00.000Z',
    updatedAt: '2026-12-01T09:20:00.000Z',
  },
];

let memoryStore: StoreData | null = null;
const rateWindows = new Map<string, number[]>();

function ensureStoreLoaded(): StoreData {
  if (memoryStore) {
    return memoryStore;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreData;
      const existingEndpoints = Array.isArray(parsed.endpoints) ? parsed.endpoints : [];
      const existingIds = new Set(existingEndpoints.map((ep) => ep.id));
      const missingSeeds = SEED_ENDPOINTS.filter((ep) => !existingIds.has(ep.id));

      memoryStore = {
        adminCredential: parsed.adminCredential ?? null,
        endpoints: [...missingSeeds, ...existingEndpoints],
        apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      };

      if (missingSeeds.length > 0) {
        persistStore(memoryStore);
      }
      return memoryStore;
    } catch {
      // Fallback to fresh store if file was corrupted
    }
  }

  memoryStore = {
    adminCredential: null,
    endpoints: [...SEED_ENDPOINTS],
    apiKeys: [],
    logs: [],
  };
  persistStore(memoryStore);
  return memoryStore;
}

function persistStore(store: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function getStore(): StoreData {
  return ensureStoreLoaded();
}

export function saveStore(): void {
  if (memoryStore) {
    persistStore(memoryStore);
  }
}

export function checkKeyRateLimit(keyId: string, limitPerMin: number): { allowed: boolean; remaining: number } {
  if (limitPerMin <= 0) {
    return { allowed: true, remaining: 999999 };
  }
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (rateWindows.get(keyId) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= limitPerMin) {
    rateWindows.set(keyId, timestamps);
    return { allowed: false, remaining: 0 };
  }
  timestamps.push(now);
  rateWindows.set(keyId, timestamps);
  return { allowed: true, remaining: Math.max(0, limitPerMin - timestamps.length) };
}

export function appendRequestLog(entry: RequestLogEntry): void {
  const store = ensureStoreLoaded();
  store.logs.unshift(entry);
  if (store.logs.length > 250) {
    store.logs.length = 250;
  }
  saveStore();
}
