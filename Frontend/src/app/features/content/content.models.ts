import { Language } from '../../i18n/languages';
export interface ArticleTranslation { id: string; language: Language; type: ArticleType; slug: string; path: string; publishedAt: string | null; }
export type ArticleType = 'news' | 'review';

/** A game the publication is about; shared by all its language versions. */
export interface ArticleGame { twitchId: string; name: string; }

export interface ContentNode {
  type: string;
  text?: string;
  attrs?: Record<string, any>;
  marks?: { type: string; attrs?: Record<string, any> }[];
  content?: ContentNode[];
}

export interface ArticleInput {
  language?: Language;
  type: ArticleType;
  slug: string;
  title: string;
  summary: string;
  seoTitle: string;
  seoDescription: string;
  body: ContentNode;
  coverId: string | null;
  revision: number;
}

export interface Article extends ArticleInput {
  language: Language;
  id: string;
  translationGroupId: string;
  translations: ArticleTranslation[];
  slugLocked: boolean;
  /** Absent in responses of an older Content Service. */
  games?: ArticleGame[];
  publishedAt: string | null;
  updatedAt: string;
}

export interface ArticleSummary {
  language?: Language;
  id: string;
  type: ArticleType;
  slug: string;
  title: string;
  summary: string;
  coverId: string | null;
  coverUrl?: string | null;
  publishedAt: string | null;
  updatedAt?: string;
  revision?: number;
}

export interface PublicationVersion {
  id: string;
  language: Language;
  title: string;
  coverId: string | null;
  publishedAt: string | null;
  /** The version itself fits the list filters; the others are shown along with it. */
  matches: boolean;
}

/** A publication in the editors' list with all its language versions. */
export interface PublicationGroup {
  id: string;
  type: ArticleType;
  updatedAt: string;
  versions: PublicationVersion[];
}

export interface PublicArticle extends Omit<ArticleInput, 'revision'> {
  language: Language;
  translationGroupId: string;
  translations: ArticleTranslation[];
  id: string;
  coverUrl?: string | null;
  publishedAt: string;
  games?: ArticleGame[];
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MediaAsset {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
}
