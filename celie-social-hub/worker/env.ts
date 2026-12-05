/** Worker bindings, vars and secrets. See wrangler.toml and .dev.vars.example. */
export interface Env {
  // Bindings
  DB: D1Database;
  MEDIA?: R2Bucket;
  JOBS?: Queue<JobMessage>;
  ASSETS?: Fetcher;

  // Vars
  APP_ENV: string;
  APP_BASE_URL: string;
  META_GRAPH_VERSION?: string;
  AI_PROVIDER?: string;
  AI_MODEL?: string;
  SESSION_TTL_HOURS?: string;

  // Secrets
  DATA_ENCRYPTION_KEY: string;
  DATA_ENCRYPTION_KEY_PREVIOUS?: string;
  BLIND_INDEX_KEY: string;
  MEDIA_URL_SIGNING_KEY?: string;
  BOOTSTRAP_TOKEN?: string;
  META_APP_ID?: string;
  META_APP_SECRET?: string;
  META_WEBHOOK_VERIFY_TOKEN?: string;
  ANTHROPIC_API_KEY?: string;
}

export type JobMessage =
  | { type: "publish"; job_id: string }
  | { type: "sync_metrics"; social_profile_id: string };

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  role_id: string;
  role_name: string;
  branch_id: string | null;
  must_change_password: boolean;
  permissions: string[];
  session_id: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: AuthUser;
    requestId: string;
  };
};
