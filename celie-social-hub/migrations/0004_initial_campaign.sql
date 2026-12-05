-- Celie Social Hub - initial launch campaign "The First Celie Girls".
-- Cashback = min(service value, 300,000) - 68,000, capped at 232,000 VND (see shared/campaign.ts).
-- Created as 'draft' so the owner reviews slots and dates before activating it.

INSERT INTO campaigns (
  id, branch_id, name, slug, description, status, starts_at, ends_at,
  total_slots, max_service_value, effective_price, max_cashback,
  eligibility_criteria, disclosure_text, terms,
  verification_window_days, requires_creator_verification, referral_enabled,
  created_by, created_at, updated_at
) VALUES (
  'cmp_first_celie_girls',
  'br_tanphu',
  'The First Celie Girls',
  'the-first-celie-girls',
  'Pre-opening founding-customer programme: the first guests try any service up to 300,000 VND for an effective 68,000 VND through cashback after their visit.',
  'draft',
  NULL,
  NULL,
  50,
  300000,
  68000,
  232000,
  '{"new_customers_only":true,"customer_types":["local","international"],"allowed_areas":[],"eligible_service_categories":[],"requires_marketing_consent":false,"requires_referral_code":false,"requires_creator_collaboration":false}',
  'Hợp tác/Tài trợ: Mình được Celie Nail Studio hoàn tiền một phần chi phí dịch vụ trong chương trình The First Celie Girls. | Sponsored: part of my service was paid back by Celie Nail Studio (The First Celie Girls programme). #hoptac #sponsored',
  'One enrollment per person while slots last. Cashback is paid after the visit once staff manually verify the service. Cashback is never conditional on posting a review, rating, or any Google review. Creators who separately agree to share content must label it with the disclosure above and submit it within the verification window.',
  7,
  0,
  1,
  NULL,
  '2026-01-01T00:00:00.000Z',
  '2026-01-01T00:00:00.000Z'
);
