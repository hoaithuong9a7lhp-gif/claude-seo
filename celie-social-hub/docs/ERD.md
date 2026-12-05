# Database ERD (Cloudflare D1)

Source of truth: `migrations/*.sql`. Ids are prefixed random strings (`cus_…`, `usr_…`), timestamps
are ISO-8601 UTC text, money is integer VND, JSON columns are text. `branch_id = NULL` means
brand-wide. `*_enc` columns are AES-256-GCM ciphertext; `*_hash` columns are HMAC blind indexes.

## Platform & access

```mermaid
erDiagram
  branches ||--o{ users : "home branch (nullable = all)"
  roles ||--o{ users : has
  users ||--o{ sessions : owns
  users ||--o{ audit_logs : "acts (soft ref)"
  users ||--o{ system_settings : "updated_by"

  branches { text id PK  text code UK  text name  text status  text timezone }
  roles { text id PK  text name UK  text permissions "JSON, custom roles only"  int is_system }
  users { text id PK  text email UK  text password_hash  text role_id FK  text branch_id FK  text status  int failed_login_count  text locked_until }
  sessions { text id PK "sha256(token)"  text user_id FK  text expires_at  text last_seen_at }
  audit_logs { text id PK  text actor_user_id  text action  text entity_type  text entity_id  text metadata "no PII"  text created_at }
  system_settings { text key PK  text value "JSON" }
  erasure_log { text id PK  text subject_type  text subject_hash  text erased_at }
```

## Social, content & media

```mermaid
erDiagram
  integration_accounts ||--o{ social_profiles : "linked asset"
  users ||--o{ social_profiles : "assigned operator"
  social_profiles ||--o{ social_metrics : records
  social_profiles ||--o{ publish_jobs : targets
  campaigns ||--o{ content_items : "campaign content"
  content_items ||--o{ content_reviews : history
  content_items ||--o{ content_media : attaches
  media_assets ||--o{ content_media : "used in"
  content_items ||--o{ publish_jobs : "published via"
  social_profiles ||--o{ inquiries : "receives"

  integration_accounts { text id PK  text provider  text asset_type  text external_id  text token_ciphertext  text scopes  text status }
  social_profiles { text id PK  text platform  text display_name  text account_owner  text account_type  text preferred_language  text target_community  text assigned_operator_id FK  text connection_method  text connection_status  text integration_account_id FK  text authorized_permissions  text content_schedule  text internal_notes }
  social_metrics { text id PK  text social_profile_id FK  text metric_date  int followers  int reach  int engagements  text source "meta_insights|manual_entry" }
  content_items { text id PK  text title  text pillar  text format  text caption_vi  text caption_en  text caption_zh  text hashtags  text status  text campaign_id FK  text target_profile_ids  text scheduled_at  text generation_mode  real duplicate_score  text approved_by FK }
  content_reviews { text id PK  text content_id FK  text reviewer_id FK  text decision  text comment }
  media_assets { text id PK  text r2_key UK  text mime_type  int size_bytes  text alt_text  text usage_rights  text source }
  publish_jobs { text id PK  text content_id FK  text social_profile_id FK  text status  text external_post_id  text error }
  calendar_events { text id PK  text title  text event_type  text starts_at  text ends_at }
  webhook_events { text id PK  text provider  text payload  int signature_valid  text received_at }
```

## CRM, campaigns, cashback, bookings

```mermaid
erDiagram
  customers ||--o{ consent_events : "consent history"
  customers ||--o{ bookings : books
  customers ||--o{ campaign_enrollments : enrolls
  customers ||--o{ referrals : "refers (referrer)"
  customers ||--o{ referrals : "referred"
  customers |o--o{ customers : "referred_by"
  customers ||--o{ inquiries : "linked thread"
  campaigns ||--o{ campaign_enrollments : has
  campaign_enrollments ||--o| cashback_payouts : "pays out"
  campaign_enrollments |o--o{ bookings : "campaign visit"
  creators ||--o{ creator_collaborations : agrees
  campaigns ||--o{ creator_collaborations : "under"
  creators |o--o| customers : "is also"
  services ||--o{ bookings : "booked service"
  inquiries ||--o{ inquiry_messages : thread

  customers { text id PK  text customer_type "local|international"  text display_name  text phone_enc  text phone_hash  text email_enc  text email_hash  text preferred_language  text self_reported_area  text country  text acquisition_source  text preferences  int marketing_consent  text consent_channels  text lead_status  text referral_code UK  text referred_by_customer_id FK  text next_follow_up_at }
  consent_events { text id PK  text customer_id FK  text action  text channels  text source  text evidence }
  customer_segments { text id PK  text name  text customer_type  text filters "JSON" }
  campaigns { text id PK  text slug UK  text status  int total_slots  int max_service_value  int effective_price  int max_cashback  text eligibility_criteria  text disclosure_text  int verification_window_days }
  campaign_enrollments { text id PK  text campaign_id FK  text customer_id FK  int slot_number  text status  int service_value  int cashback_amount  text referrer_customer_id FK }
  cashback_payouts { text id PK  text enrollment_id FK,UK  int amount  text status  text method  text payment_reference_enc  text approved_by  text paid_by }
  referrals { text id PK  text referrer_customer_id FK  text referred_customer_id FK  text campaign_id FK  text status }
  creators { text id PK  text display_name  text primary_platform  text handle  int follower_count  text status  int disclosure_agreed  text contact_enc  text payout_details_enc }
  creator_collaborations { text id PK  text creator_id FK  text campaign_id FK  text agreed_deliverables  text service_date  text verification_due_at  text status  int disclosure_confirmed  text deliverable_links }
  services { text id PK  text name  text category  int duration_min  int price }
  bookings { text id PK  text customer_id FK  text service_id FK  text scheduled_at  text status  text source  int price_final  text campaign_enrollment_id FK }
  inquiries { text id PK  text channel  text external_thread_id  text customer_id FK  text status  text assigned_to FK  text last_inbound_at }
  inquiry_messages { text id PK  text inquiry_id FK  text direction  text delivery  text delivery_status }
```

## Operations

```mermaid
erDiagram
  task_templates ||--o{ daily_tasks : generates
  roles ||--o{ task_templates : "assignee role"
  users ||--o{ daily_tasks : "assigned to"

  task_templates { text id PK  text title  text category  text recurrence  int weekday  text assignee_role_id FK  text assignee_user_id FK  int only_when_pending  int enabled }
  daily_tasks { text id PK  text task_date  text template_id FK  text generation_key UK  text title  text category  text assigned_to FK  text status  int related_count  int human_only  text generated_by }
```

## Integrity rules enforced in SQL

- `campaigns`: `effective_price + max_cashback <= max_service_value`; `total_slots > 0`.
- `campaign_enrollments`: one enrollment per customer per campaign; `slot_number` unique per campaign
  (atomic slot allocation - concurrent enrollments cannot oversell slots).
- `cashback_payouts`: one payout per enrollment.
- `referrals`: a customer can be referred once per campaign.
- `inquiries` / `inquiry_messages`: unique external thread / message ids (webhook idempotency).
- `daily_tasks.generation_key`: idempotent plan generation.
- `social_metrics`: one row per profile, day and source.
