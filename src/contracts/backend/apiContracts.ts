import type { ArticleAST, ArticleResourceManifest, AudioTimeline, SentenceTranslations } from './contentSchema';

export interface ApiError { code: string; message: string; requestId?: string }
export interface ArticleAstResponse { articleId: string; publishVersion: number; schemaVersion: string; ast: ArticleAST }
export interface ArticlePackageResponse {
 articleId:string; schemaVersion:string; publishVersion:number;
 manifest: ArticleResourceManifest; audioTimeline: AudioTimeline; packageUrl: string;
 package:{url:string;sha256:string;compression:'gzip';hashScope:'uncompressed-json';expiresAt:string};
 audio:{url:string;sha256:string;durationMs:number;contentType:string;expiresAt:string};
}
/** JSON document inside the gzip object, distinct from the signed download response. */
export interface ArticlePackageDocument {
  schemaVersion: string;
  articleId: string;
  publishVersion: number;
  articleAst: ArticleAST;
  audioTimeline: AudioTimeline;
  sentenceTranslations?: SentenceTranslations;
  [resource: string]: unknown;
}

export interface CourseArticleSummary {articleId:string;title:string;publishVersion:number;status:'published';packageEndpoint:string}
export interface CourseSummary { id: string; title: string; description?: string }
export interface ArticleSummary { id: string; title: string; publishVersion: number; status: 'published' }
export type ArticleWorkflowStatus = 'draft' | 'reviewed' | 'published' | 'archived';
export interface TeacherArticleSummary { articleId: string; title: string; status: ArticleWorkflowStatus; revision: number; publishVersion: number }
export interface TeacherArticleTranslationFields {
  /** Omission preserves the stored resource in a patch; null clears it. */
  sentenceTranslations?: SentenceTranslations | null;
}
export interface TeacherDraftUpdate extends TeacherArticleTranslationFields { expectedRevision: number; articleAst?: ArticleAST; audioTimeline?: AudioTimeline }
export interface TeacherArticleTranslationDetail { sentenceTranslations: SentenceTranslations | null }
export interface VocabularyReviewRequest { lexicalId: string; rating: 'forgot' | 'hard' | 'good' | 'easy'; clientEventId: string; contentId?: string }
export interface AttemptCreateRequest { contentId: string; activityType: 'reading_quiz' | 'cloze_fill' | 'cloze_spell'; activityRef: string; publishVersion: number; answer: Record<string, unknown> }
