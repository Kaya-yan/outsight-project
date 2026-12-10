export interface Database {
  public: {
    Tables: {
      profiles: {
        Relationships: [];
        Row: {
          id: string;
          username: string;
          display_name: string | null;
          email: string;
          avatar_url: string | null;
          role: "admin" | "lead_researcher" | "researcher" | "coder" | "viewer";
          research_roles: string[];
          institution: string | null;
          is_active: boolean;
          metadata: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          username: string;
          display_name?: string | null;
          email: string;
          avatar_url?: string | null;
          role?: "admin" | "lead_researcher" | "researcher" | "coder" | "viewer";
          research_roles?: string[];
          institution?: string | null;
          is_active?: boolean;
          metadata?: Record<string, unknown>;
        };
        Update: {
          username?: string;
          display_name?: string | null;
          avatar_url?: string | null;
          role?: "admin" | "lead_researcher" | "researcher" | "coder" | "viewer";
          research_roles?: string[];
          institution?: string | null;
          is_active?: boolean;
          metadata?: Record<string, unknown>;
        };
      };
      coding_frameworks: {
        Relationships: [];
        Row: {
          id: string;
          name: string;
          name_zh: string | null;
          description: string | null;
          version: number;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          name_zh?: string | null;
          description?: string | null;
          version?: number;
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          name_zh?: string | null;
          description?: string | null;
          version?: number;
          is_active?: boolean;
        };
      };
      coding_nodes: {
        Relationships: [];
        Row: {
          id: string;
          framework_id: string;
          parent_id: string | null;
          code: string;
          label: string;
          label_zh: string | null;
          description: string | null;
          level: number;
          lft: number | null;
          rgt: number | null;
          color: string;
          is_active: boolean;
          sort_order: number;
          metadata: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          framework_id: string;
          parent_id?: string | null;
          code: string;
          label: string;
          label_zh?: string | null;
          description?: string | null;
          level?: number;
          lft?: number | null;
          rgt?: number | null;
          color?: string;
          is_active?: boolean;
          sort_order?: number;
          metadata?: Record<string, unknown>;
        };
        Update: {
          parent_id?: string | null;
          code?: string;
          label?: string;
          label_zh?: string | null;
          description?: string | null;
          level?: number;
          lft?: number | null;
          rgt?: number | null;
          color?: string;
          is_active?: boolean;
          sort_order?: number;
          metadata?: Record<string, unknown>;
        };
      };
      articles: {
        Relationships: [];
        Row: {
          id: string;
          title: string;
          title_zh: string | null;
          url: string;
          source: string;
          media: string;
          source_type: "mainstream_media" | "social_media" | "academic_journal" | "government" | "other";
          publish_date: string | null;
          period: string | null;
          language: "en" | "zh" | "bilingual";
          author: string | null;
          abstract: string | null;
          full_text: string | null;
          full_text_status: "missing" | "partial" | "complete" | "manual_uploaded" | "paywalled";
          url_hash: string | null;
          content: string | null;
          word_count: number | null;
          keywords: string[];
          keyword_combo: string[];
          region: string | null;
          status: string;
          metadata: Record<string, unknown>;
          is_archived: boolean;
          archived_at: string | null;
          collection_batch_id: string | null;
          ai_summary: string | null;
          ai_sentiment: string | null;
          ai_confidence: number | null;
          ai_framework_hint: string | null;
          ai_evidence_quotes: string[];
          created_by: string | null;
          created_at: string;
          updated_at: string;
          content_fetched_at: string | null;
        };
        Insert: {
          id?: string;
          title: string;
          title_zh?: string | null;
          url: string;
          source?: string;
          media?: string;
          source_type?: "mainstream_media" | "social_media" | "academic_journal" | "government" | "other";
          publish_date?: string | null;
          period?: string | null;
          language?: "en" | "zh" | "bilingual";
          author?: string | null;
          abstract?: string | null;
          full_text?: string | null;
          full_text_status?: "missing" | "partial" | "complete" | "manual_uploaded" | "paywalled";
          url_hash?: string | null;
          content?: string | null;
          word_count?: number | null;
          keywords?: string[];
          keyword_combo?: string[];
          region?: string | null;
          status?: string;
          metadata?: Record<string, unknown>;
          collection_batch_id?: string | null;
          ai_summary?: string | null;
          ai_sentiment?: string | null;
          ai_confidence?: number | null;
          ai_framework_hint?: string | null;
          ai_evidence_quotes?: string[];
          created_by?: string | null;
          content_fetched_at?: string | null;
        };
        Update: {
          title?: string;
          title_zh?: string | null;
          url?: string;
          source?: string;
          media?: string;
          source_type?: "mainstream_media" | "social_media" | "academic_journal" | "government" | "other";
          publish_date?: string | null;
          period?: string | null;
          language?: "en" | "zh" | "bilingual";
          author?: string | null;
          abstract?: string | null;
          full_text?: string | null;
          full_text_status?: "missing" | "partial" | "complete" | "manual_uploaded" | "paywalled";
          url_hash?: string | null;
          content?: string | null;
          word_count?: number | null;
          keywords?: string[];
          keyword_combo?: string[];
          region?: string | null;
          status?: string;
          metadata?: Record<string, unknown>;
          is_archived?: boolean;
          archived_at?: string | null;
          ai_summary?: string | null;
          ai_sentiment?: string | null;
          ai_confidence?: number | null;
          ai_framework_hint?: string | null;
          ai_evidence_quotes?: string[];
          content_fetched_at?: string | null;
        };
      };
      annotations: {
        Relationships: [];
        Row: {
          id: string;
          article_id: string;
          node_id: string;
          coder_id: string | null;
          source: "ai" | "human";
          task_id: string | null;
          quote_text: string | null;
          start_offset: number | null;
          end_offset: number | null;
          note: string | null;
          confidence: number | null;
          is_resolved: boolean;
          resolved_by: string | null;
          resolved_at: string | null;
          metadata: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          article_id: string;
          node_id: string;
          coder_id?: string | null;
          source?: "ai" | "human";
          task_id?: string | null;
          quote_text?: string | null;
          start_offset?: number | null;
          end_offset?: number | null;
          note?: string | null;
          confidence?: number | null;
          metadata?: Record<string, unknown>;
        };
        Update: {
          node_id?: string;
          coder_id?: string | null;
          source?: "ai" | "human";
          task_id?: string | null;
          quote_text?: string | null;
          start_offset?: number | null;
          end_offset?: number | null;
          note?: string | null;
          confidence?: number | null;
          is_resolved?: boolean;
          resolved_by?: string | null;
          resolved_at?: string | null;
          metadata?: Record<string, unknown>;
        };
      };
      assignments: {
        Relationships: [];
        Row: {
          id: string;
          article_id: string;
          assignee_id: string;
          assigned_by: string;
          status: "assigned" | "in_progress" | "completed" | "reviewed" | "disputed";
          priority: number;
          due_date: string | null;
          completed_at: string | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          article_id: string;
          assignee_id: string;
          assigned_by: string;
          status?: "assigned" | "in_progress" | "completed" | "reviewed" | "disputed";
          priority?: number;
          due_date?: string | null;
          note?: string | null;
        };
        Update: {
          status?: "assigned" | "in_progress" | "completed" | "reviewed" | "disputed";
          priority?: number;
          due_date?: string | null;
          completed_at?: string | null;
          note?: string | null;
        };
      };
      collection_logs: {
        Relationships: [];
        Row: {
          id: string;
          batch_id: string;
          source: string;
          query_params: Record<string, unknown>;
          articles_fetched: number;
          articles_new: number;
          status: "running" | "completed" | "failed" | "partial";
          error_message: string | null;
          started_at: string;
          completed_at: string | null;
          triggered_by: string | null;
        };
        Insert: {
          id?: string;
          batch_id: string;
          source: string;
          query_params?: Record<string, unknown>;
          articles_fetched?: number;
          articles_new?: number;
          status?: "running" | "completed" | "failed" | "partial";
          error_message?: string | null;
          triggered_by?: string | null;
        };
        Update: {
          articles_fetched?: number;
          articles_new?: number;
          status?: "running" | "completed" | "failed" | "partial";
          error_message?: string | null;
          completed_at?: string | null;
        };
      };
      activity_logs: {
        Relationships: [{ foreignKeyName: "activity_logs_user_id_fkey", columns: ["user_id"], referencedRelation: "profiles", referencedColumns: ["id"] }];
        Row: {
          id: string;
          user_id: string;
          action: string;
          entity_type: string;
          entity_id: string | null;
          details: Record<string, unknown>;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          details?: Record<string, unknown>;
          ip_address?: string | null;
          user_agent?: string | null;
        };
        Update: Record<string, unknown>;
      };
      ai_queue: {
        Relationships: [];
        Row: {
          id: string;
          job_type: "summarize" | "classify" | "sentiment" | "extract_entities" | "suggest_codes" | "translate" | "qa";
          status: "pending" | "processing" | "completed" | "failed" | "cancelled";
          priority: number;
          payload: Record<string, unknown>;
          result: Record<string, unknown> | null;
          model: string;
          tokens_used: number | null;
          error_message: string | null;
          retry_count: number;
          max_retries: number;
          created_by: string | null;
          created_at: string;
          started_at: string | null;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          job_type: "summarize" | "classify" | "sentiment" | "extract_entities" | "suggest_codes" | "translate" | "qa";
          status?: "pending" | "processing" | "completed" | "failed" | "cancelled";
          priority?: number;
          payload?: Record<string, unknown>;
          model?: string;
          max_retries?: number;
          created_by?: string | null;
        };
        Update: {
          status?: "pending" | "processing" | "completed" | "failed" | "cancelled";
          result?: Record<string, unknown> | null;
          tokens_used?: number | null;
          error_message?: string | null;
          retry_count?: number;
          started_at?: string | null;
          completed_at?: string | null;
        };
      };
      ai_prompts: {
        Relationships: [];
        Row: {
          id: string;
          name: string;
          description: string | null;
          job_type: string;
          system_prompt: string;
          user_prompt_template: string;
          variables: unknown[];
          model: string;
          temperature: number;
          max_tokens: number;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          job_type: string;
          system_prompt: string;
          user_prompt_template: string;
          variables?: unknown[];
          model?: string;
          temperature?: number;
          max_tokens?: number;
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          description?: string | null;
          system_prompt?: string;
          user_prompt_template?: string;
          variables?: unknown[];
          model?: string;
          temperature?: number;
          max_tokens?: number;
          is_active?: boolean;
        };
      };
      crawl_jobs: {
        Relationships: [];
        Row: {
          id: string;
          status: "pending" | "running" | "partial_complete" | "completed" | "failed" | "timeout";
          progress: number;
          total_fetched: number;
          total_new: number;
          batch_index: number;
          batch_total: number;
          error_message: string | null;
          query_params: Record<string, unknown>;
          created_at: string;
          finished_at: string | null;
          triggered_by: string | null;
        };
        Insert: {
          id?: string;
          status?: "pending" | "running" | "partial_complete" | "completed" | "failed" | "timeout";
          progress?: number;
          total_fetched?: number;
          total_new?: number;
          batch_index?: number;
          batch_total?: number;
          error_message?: string | null;
          query_params?: Record<string, unknown>;
          triggered_by?: string | null;
        };
        Update: {
          status?: "pending" | "running" | "partial_complete" | "completed" | "failed" | "timeout";
          progress?: number;
          total_fetched?: number;
          total_new?: number;
          batch_index?: number;
          batch_total?: number;
          error_message?: string | null;
          query_params?: Record<string, unknown>;
          finished_at?: string | null;
          triggered_by?: string | null;
        };
      };
      coding_attributes: {
        Relationships: [];
        Row: {
          id: string;
          group_code: "issue" | "source" | "evaluation" | "strategy";
          code: string;
          label: string;
          definition: string | null;
          sort_order: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_code: "issue" | "source" | "evaluation" | "strategy";
          code: string;
          label: string;
          definition?: string | null;
          sort_order?: number;
          is_active?: boolean;
        };
        Update: {
          label?: string;
          definition?: string | null;
          sort_order?: number;
          is_active?: boolean;
        };
      };
      article_frames: {
        Relationships: [];
        Row: {
          id: string;
          article_id: string;
          coder_id: string | null;
          framework_id: string;
          node_id: string;
          source: "ai" | "human";
          confidence: number | null;
          model: string | null;
          prompt_version: string | null;
          evidence: Record<string, unknown>;
          review_status: "not_reviewed" | "pending" | "accepted" | "modified" | "rejected";
          reviewed_by: string | null;
          reviewed_at: string | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          article_id: string;
          coder_id?: string | null;
          framework_id: string;
          node_id: string;
          source: "ai" | "human";
          confidence?: number | null;
          model?: string | null;
          prompt_version?: string | null;
          evidence?: Record<string, unknown>;
          review_status?: "not_reviewed" | "pending" | "accepted" | "modified" | "rejected";
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          note?: string | null;
        };
        Update: {
          coder_id?: string | null;
          framework_id?: string;
          node_id?: string;
          source?: "ai" | "human";
          confidence?: number | null;
          model?: string | null;
          prompt_version?: string | null;
          evidence?: Record<string, unknown>;
          review_status?: "not_reviewed" | "pending" | "accepted" | "modified" | "rejected";
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          note?: string | null;
        };
      };
      article_attributes: {
        Relationships: [];
        Row: {
          id: string;
          article_id: string;
          coder_id: string | null;
          attribute_id: string;
          source: "ai" | "human";
          is_primary: boolean;
          confidence: number | null;
          review_status: "not_reviewed" | "pending" | "accepted" | "modified" | "rejected";
          created_at: string;
        };
        Insert: {
          id?: string;
          article_id: string;
          coder_id?: string | null;
          attribute_id: string;
          source: "ai" | "human";
          is_primary?: boolean;
          confidence?: number | null;
          review_status?: "not_reviewed" | "pending" | "accepted" | "modified" | "rejected";
        };
        Update: {
          coder_id?: string | null;
          attribute_id?: string;
          source?: "ai" | "human";
          is_primary?: boolean;
          confidence?: number | null;
          review_status?: "not_reviewed" | "pending" | "accepted" | "modified" | "rejected";
        };
      };
      coding_sample: {
        Relationships: [{ foreignKeyName: "coding_sample_article_id_fkey", columns: ["article_id"], referencedRelation: "articles", referencedColumns: ["id"] }];
        Row: {
          id: string;
          article_id: string;
          stratum: string | null;
          selected_by: string | null;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          article_id: string;
          stratum?: string | null;
          selected_by?: string | null;
          note?: string | null;
        };
        Update: {
          stratum?: string | null;
          note?: string | null;
        };
      };
      dual_coding_rounds: {
        Relationships: [];
        Row: {
          id: string;
          article_id: string;
          coder_a_id: string;
          coder_b_id: string;
          status: "in_progress" | "both_done" | "disputed" | "arbitrated";
          agreement_rate: number | null;
          kappa: number | null;
          arbiter_id: string | null;
          arbiter_note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          article_id: string;
          coder_a_id: string;
          coder_b_id: string;
          status?: "in_progress" | "both_done" | "disputed" | "arbitrated";
          agreement_rate?: number | null;
          kappa?: number | null;
          arbiter_id?: string | null;
          arbiter_note?: string | null;
        };
        Update: {
          status?: "in_progress" | "both_done" | "disputed" | "arbitrated";
          agreement_rate?: number | null;
          kappa?: number | null;
          arbiter_id?: string | null;
          arbiter_note?: string | null;
        };
      };
      coding_tasks: {
        Relationships: [];
        Row: {
          id: string;
          article_id: string;
          task_type: "solo" | "dual";
          framework_id: string | null;
          coder_a_id: string | null;
          coder_b_id: string | null;
          reviewer_id: string | null;
          status: "open" | "in_progress" | "completed" | "reviewed";
          coder_a_done: boolean;
          coder_b_done: boolean;
          agreement_rate: number | null;
          kappa: number | null;
          reviewer_note: string | null;
          reviewed_at: string | null;
          priority: number;
          due_date: string | null;
          notes: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          article_id: string;
          task_type?: "solo" | "dual";
          framework_id?: string | null;
          coder_a_id?: string | null;
          coder_b_id?: string | null;
          reviewer_id?: string | null;
          status?: "open" | "in_progress" | "completed" | "reviewed";
          coder_a_done?: boolean;
          coder_b_done?: boolean;
          agreement_rate?: number | null;
          kappa?: number | null;
          priority?: number;
          due_date?: string | null;
          notes?: string | null;
          created_by: string;
        };
        Update: {
          status?: "open" | "in_progress" | "completed" | "reviewed";
          coder_a_done?: boolean;
          coder_b_done?: boolean;
          agreement_rate?: number | null;
          kappa?: number | null;
          reviewer_id?: string | null;
          reviewer_note?: string | null;
          reviewed_at?: string | null;
          priority?: number;
          due_date?: string | null;
          notes?: string | null;
        };
      };
      literature_notes: {
        Relationships: [{ foreignKeyName: "literature_notes_author_id_fkey", columns: ["author_id"], referencedRelation: "profiles", referencedColumns: ["id"] }];
        Row: {
          id: string;
          title: string;
          author: string | null;
          publish_date: string | null;
          journal: string | null;
          url: string | null;
          summary: string | null;
          abstract: string | null;
          key_points: string[];
          inspiration: string | null;
          research_method: string | null;
          reader_name: string | null;
          notes: string | null;
          for_review: boolean;
          rating: number | null;
          tags: string[];
          attachment_path: string | null;
          attachment_name: string | null;
          read_count: number;
          like_count: number;
          created_by: string;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          author?: string | null;
          publish_date?: string | null;
          journal?: string | null;
          url?: string | null;
          summary?: string | null;
          abstract?: string | null;
          key_points?: string[];
          research_method?: string | null;
          reader_name?: string | null;
          inspiration?: string | null;
          notes?: string | null;
          for_review?: boolean;
          rating?: number | null;
          tags?: string[];
          attachment_path?: string | null;
          attachment_name?: string | null;
          created_by: string;
          updated_by?: string | null;
        };
        Update: {
          title?: string;
          author?: string | null;
          publish_date?: string | null;
          journal?: string | null;
          url?: string | null;
          summary?: string | null;
          abstract?: string | null;
          key_points?: string[];
          research_method?: string | null;
          reader_name?: string | null;
          inspiration?: string | null;
          notes?: string | null;
          for_review?: boolean;
          rating?: number | null;
          tags?: string[];
          attachment_path?: string | null;
          attachment_name?: string | null;
          read_count?: number;
          like_count?: number;
          updated_by?: string | null;
        };
      };
      literature_comments: {
        Relationships: [{ foreignKeyName: "literature_comments_author_id_fkey", columns: ["author_id"], referencedRelation: "profiles", referencedColumns: ["id"] }, { foreignKeyName: "literature_comments_note_id_fkey", columns: ["note_id"], referencedRelation: "literature_notes", referencedColumns: ["id"] }];
        Row: {
          id: string;
          note_id: string;
          author_id: string;
          parent_id: string | null;
          content: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          note_id: string;
          author_id: string;
          parent_id?: string | null;
          content: string;
        };
        Update: {
          content?: string;
        };
      };
      literature_reactions: {
        Relationships: [];
        Row: {
          id: string;
          note_id: string;
          user_id: string;
          reaction_type: "read" | "like";
          created_at: string;
        };
        Insert: {
          id?: string;
          note_id: string;
          user_id: string;
          reaction_type: "read" | "like";
        };
        Update: Record<string, never>;
      };
    };
    Views: Record<string, never>;
    Functions: {
      archive_old_articles: {
        Args: { cutoff: string };
        Returns: number;
      };
      increment_crawl_job_counters: {
        Args: { p_job_id: string; p_fetched_delta?: number; p_new_delta?: number };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
  };
}

export type Tables = Database["public"]["Tables"];
export type Profile = Tables["profiles"]["Row"];
export type CodingFramework = Tables["coding_frameworks"]["Row"];
export type CodingNode = Tables["coding_nodes"]["Row"];
export type Article = Tables["articles"]["Row"];
export type Annotation = Tables["annotations"]["Row"];
export type Assignment = Tables["assignments"]["Row"];
export type CollectionLog = Tables["collection_logs"]["Row"];
export type ActivityLog = Tables["activity_logs"]["Row"];
export type AiJob = Tables["ai_queue"]["Row"];
export type AiPrompt = Tables["ai_prompts"]["Row"];
export type DualCodingRound = Tables["dual_coding_rounds"]["Row"];
export type CrawlJob = Tables["crawl_jobs"]["Row"];
export type CodingTask = Tables["coding_tasks"]["Row"];
export type LiteratureNote = Tables["literature_notes"]["Row"];
export type LiteratureComment = Tables["literature_comments"]["Row"];
export type LiteratureReaction = Tables["literature_reactions"]["Row"];

export type FullTextStatus = "missing" | "partial" | "complete" | "manual_uploaded" | "paywalled";

export type DualCodingRoundStatus =
  | "in_progress"
  | "both_done"
  | "disputed"
  | "arbitrated";

export type ArticleStatus =
  | "待发现"
  | "已入库"
  | "已下载全文"
  | "已清洗"
  | "已预读"
  | "待编码"
  | "编码完成"
  | "已封存";

export const ARTICLE_STATUS_TRANSITIONS: Record<ArticleStatus, ArticleStatus[]> = {
  "待发现": ["已入库"],
  "已入库": ["已下载全文", "已封存"],
  // 收割机/清洗管道产出的已是净文本，实践中常直接进入编码；
  // AI 预读也存在 已下载全文→已预读 的直达（见 api/ai/pre-read）。
  "已下载全文": ["已清洗", "已预读", "待编码", "已封存"],
  "已清洗": ["已预读", "待编码", "已封存"],
  "已预读": ["待编码", "已封存"],
  "待编码": ["编码完成", "已封存"],
  "编码完成": ["已封存"],
  "已封存": [],
};

export type TaskStatus = "open" | "in_progress" | "completed" | "reviewed";

/** Map legacy article statuses into readiness groups. No DB changes needed. */
export const ARTICLE_READY_GROUP: Record<string, "discovered" | "processing" | "ready" | "coded" | "archived"> = {
  "待发现": "discovered",
  "已入库": "discovered",
  "已下载全文": "processing",
  "已清洗": "processing",
  "已预读": "processing",
  "待编码": "ready",
  "编码完成": "coded",
  "已封存": "archived",
};
