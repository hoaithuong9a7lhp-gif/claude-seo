/**
 * Vietnamese for text the Worker writes itself and the UI displays: generated daily tasks, the
 * seeded task templates, system role names, integration status details. Staff-typed text is
 * never translated.
 */
import type { ServerPattern } from "@/lib/i18n";
import {
  ELIGIBILITY_PATTERNS,
  ELIGIBILITY_TEXTS,
  INTEGRATION_PATTERNS,
  REPLY_PATTERNS,
  REPLY_TEXTS,
  enumLabel,
  translateError,
  viDateTime,
  viNumber,
} from "./errors";

/** First sentence of a manual posting task description (worker/routes/content.ts, worker/seed/demo.ts). */
const MANUAL_POSTING_REASONS: Record<string, string> = {
  "Personal profile - post by hand.": "Tài khoản cá nhân - đăng thủ công.",
  "Profile not connected to an API - post by hand.": "Tài khoản chưa kết nối API - đăng thủ công.",
};

/** "zalo, email" (raw consent channels) -> "Zalo, Email"; "none" when the customer has none. */
function consentChannels(list: string): string {
  if (list === "none") return "không có";
  return list
    .split(", ")
    .map((c) => enumLabel(c.trim()))
    .join(", ");
}

export const VI_SERVER: Record<string, string> = {
  // System roles: names and descriptions (migrations/0001_foundation.sql); labels match VI_ENUMS role ids
  Owner: "Chủ tiệm",
  Administrator: "Quản trị viên",
  "Marketing Manager": "Quản lý marketing",
  "Content Creator": "Người làm nội dung",
  "Community Operator": "Chăm sóc khách hàng",
  Finance: "Kế toán",
  "Analyst (read-only)": "Phân tích số liệu (chỉ xem)",
  "Studio owner. Full access including users, settings and cashback payment.": "Chủ tiệm. Toàn quyền, kể cả người dùng, cài đặt và chi hoàn tiền.",
  "Operations administrator. Full access except ownership transfer.": "Quản trị vận hành. Toàn quyền, trừ chuyển quyền chủ tiệm.",
  "Approves content, runs campaigns, verifies creator deliverables, approves cashback.": "Duyệt nội dung, chạy chiến dịch, xác minh nội dung cam kết của creator, duyệt hoàn tiền.",
  "Drafts content, manages media and the content calendar.": "Soạn nội dung, quản lý ảnh & video và lịch nội dung.",
  "Handles inquiries, customer records, bookings and daily follow-ups.": "Xử lý yêu cầu từ khách, hồ sơ khách hàng, lịch hẹn và liên hệ lại hằng ngày.",
  "Pays approved cashback and exports payment records.": "Chi các khoản hoàn tiền đã duyệt và xuất hồ sơ chi trả.",
  "Read-only access to analytics and non-sensitive records.": "Chỉ xem phân tích và các hồ sơ không nhạy cảm.",

  // Permission catalog sent by GET /api/permissions (shared/permissions.ts)
  "View the dashboard": "Xem bảng điều khiển",
  "View social profiles": "Xem tài khoản mạng xã hội",
  "Create and edit social profiles": "Tạo và sửa tài khoản mạng xã hội",
  "Connect profiles through official OAuth": "Kết nối tài khoản qua OAuth chính thức",
  "View content": "Xem nội dung",
  "Create and edit content drafts, use the AI studio": "Tạo và sửa bản nháp nội dung, dùng studio AI",
  "Approve content or request changes": "Duyệt nội dung hoặc yêu cầu chỉnh sửa",
  "Schedule and publish approved content": "Lên lịch và đăng nội dung đã duyệt",
  "View media library": "Xem thư viện ảnh & video",
  "Upload, edit and delete media": "Tải lên, sửa và xóa ảnh & video",
  "View content calendar": "Xem lịch nội dung",
  "Create and edit calendar events": "Tạo và sửa sự kiện trên lịch",
  "View community inbox": "Xem hộp thư khách hàng",
  "Reply to inquiries and manage threads": "Trả lời yêu cầu từ khách và quản lý cuộc trò chuyện",
  "View customer records (masked contact details)": "Xem hồ sơ khách hàng (thông tin liên hệ được che)",
  "Create and edit customer records, record consent": "Tạo và sửa hồ sơ khách hàng, ghi nhận đồng ý",
  "Reveal full contact details": "Xem đầy đủ thông tin liên hệ",
  "Export customer data to CSV": "Xuất dữ liệu khách hàng ra CSV",
  "Erase customer records": "Xóa vĩnh viễn hồ sơ khách hàng",
  "View creators and collaborations": "Xem creator và các hợp tác",
  "Create and edit creators and collaborations": "Tạo và sửa creator và các hợp tác",
  "Approve or reject creator applications": "Duyệt hoặc từ chối hồ sơ ứng tuyển của creator",
  "View daily tasks": "Xem việc hằng ngày",
  "Update own tasks and add tasks": "Cập nhật việc của mình và thêm việc",
  "Configure task templates and generate plans": "Cấu hình mẫu việc và tạo kế hoạch",
  "View campaigns and enrollments": "Xem chiến dịch và lượt đăng ký",
  "Create campaigns and enroll customers": "Tạo chiến dịch và đăng ký khách tham gia",
  "Verify services and creator deliverables": "Xác minh dịch vụ và nội dung cam kết của creator",
  "View cashback payouts": "Xem các khoản hoàn tiền",
  "Approve or reject cashback": "Duyệt hoặc từ chối hoàn tiền",
  "Mark cashback as paid": "Đánh dấu đã chi hoàn tiền",
  "View bookings": "Xem lịch hẹn",
  "Create and edit bookings and the service menu": "Tạo và sửa lịch hẹn và bảng dịch vụ",
  "View analytics": "Xem phân tích",
  "Manage users and roles": "Quản lý người dùng và vai trò",
  "View audit logs": "Xem nhật ký hệ thống",
  "View system settings": "Xem cài đặt hệ thống",
  "Change system settings and branches": "Thay đổi cài đặt hệ thống và chi nhánh",
  // Permission group labels not already in common.ts (Dashboard, Community, Customers... are)
  "Social profiles": "Tài khoản mạng xã hội",
  Content: "Nội dung",
  Media: "Ảnh & video",
  Calendar: "Lịch",
  Tasks: "Việc",
  Users: "Người dùng",
  Audit: "Nhật ký",

  // Seeded task templates (migrations/0003_crm_operations.sql); generated daily tasks copy them
  "Draft content for upcoming posts": "Soạn nội dung cho các bài đăng sắp tới",
  "Draft captions in the brand voice. AI/template drafts must still go through human approval.": "Soạn caption theo giọng thương hiệu. Bản nháp từ AI/mẫu soạn sẵn vẫn phải được người duyệt.",
  "Review and approve content": "Xem và duyệt nội dung",
  "Approve or request changes for items waiting in review.": "Duyệt hoặc yêu cầu chỉnh sửa các mục đang chờ duyệt.",
  "Respond to incoming customer inquiries": "Trả lời yêu cầu từ khách",
  "Reply personally to each open inquiry. One-to-one replies only; no bulk messages.": "Trả lời riêng từng yêu cầu đang mở. Chỉ trả lời một-một, không gửi tin hàng loạt.",
  "Review creator applications": "Xét duyệt hồ sơ ứng tuyển của creator",
  "Review applications on merit; confirm the creator accepts sponsorship disclosure.": "Xét hồ sơ dựa trên chất lượng thực tế; xác nhận creator đồng ý công bố tài trợ.",
  "Update customer records": "Cập nhật hồ sơ khách hàng",
  "Complete new lead records from today's conversations and bookings.": "Hoàn thiện hồ sơ khách tiềm năng mới từ các cuộc trò chuyện và lịch hẹn hôm nay.",
  "Follow up with consenting customers": "Liên hệ lại khách đã đồng ý nhận tin",
  "Only customers with active marketing consent on the chosen channel.": "Chỉ những khách đang đồng ý nhận tin trên kênh đã chọn.",
  "Verify campaign deliverables": "Xác minh nội dung cam kết của chiến dịch",
  "Check creator posts for agreed deliverables and clear sponsorship disclosure.": "Kiểm tra bài đăng của creator có đủ nội dung cam kết và công bố tài trợ rõ ràng.",
  "Post manually on human-operated profiles": "Đăng bài thủ công trên các tài khoản do người vận hành",
  "Personal profiles are never automated: publish these approved posts by hand.": "Tài khoản cá nhân không bao giờ được tự động hóa: hãy tự tay đăng các bài đã duyệt này.",
  "Review marketing performance": "Đánh giá hiệu quả marketing",
  "Weekly review of acquisition, campaign slots, cashback and content performance.": "Đánh giá hằng tuần về khách mới, suất chiến dịch, hoàn tiền và hiệu quả nội dung.",

  // Task generation skip reasons (worker/domain/tasks.ts)
  "not scheduled today": "hôm nay không có lịch",
  "created per post when content is scheduled": "tạo theo từng bài khi nội dung được lên lịch",
  "nothing pending": "không có gì đang chờ",
  "already generated": "đã tạo rồi",

  // Notes written on tasks (worker/routes/customers.ts)
  "Consent withdrawn": "Khách đã rút lại đồng ý",

  // Integration status `detail` (worker/routes/integrations.ts, worker/integrations/ai.ts, meta.ts)
  "Cloudflare R2 bucket bound as MEDIA": "Đã gắn bucket Cloudflare R2 với tên MEDIA",
  "Bind an R2 bucket as MEDIA to enable uploads.": "Gắn một bucket R2 với tên MEDIA để bật tính năng tải lên.",
  "Cloudflare Queue bound as JOBS": "Đã gắn Cloudflare Queue với tên JOBS",
  "Bind a Queue as JOBS; publishing then runs inside the cron job.": "Hãy gắn một Queue với tên JOBS; hiện việc đăng bài đang chạy trong cron job.",
  "Claude via the Anthropic Messages API. Drafts still require human approval.": "Claude qua Anthropic Messages API. Bản nháp vẫn cần người duyệt.",
  "AI_PROVIDER is anthropic but ANTHROPIC_API_KEY is missing - using offline templates. Translation is unavailable.":
    "AI_PROVIDER là anthropic nhưng thiếu ANTHROPIC_API_KEY - đang dùng mẫu soạn sẵn ngoại tuyến. Chưa dịch được.",
  "Offline template generator (not AI). Set AI_PROVIDER=anthropic and ANTHROPIC_API_KEY for AI drafts and translation.":
    "Trình tạo mẫu soạn sẵn ngoại tuyến (không phải AI). Đặt AI_PROVIDER=anthropic và ANTHROPIC_API_KEY để soạn nháp và dịch bằng AI.",
  "Set META_APP_ID and META_APP_SECRET to connect Facebook Pages and Instagram professional accounts.":
    "Đặt META_APP_ID và META_APP_SECRET để kết nối Trang Facebook và tài khoản Instagram chuyên nghiệp.",

  // Caption generation notes (worker/integrations/ai.ts)
  "Template draft - not AI generated. Rewrite the wording, check every fact and price, then submit for review.":
    "Bản nháp từ mẫu soạn sẵn - không do AI tạo. Hãy viết lại câu chữ, kiểm tra mọi thông tin và giá, rồi gửi duyệt.",
  "AI draft - a person must review and approve it before publishing.": "Bản nháp AI - cần có người xem và duyệt trước khi đăng.",

  // Review history comments (worker/routes/content.ts)
  "Captions edited after approval - approval revoked automatically.": "Caption đã được sửa sau khi duyệt - tự động thu hồi duyệt.",
  "Media changed after approval - approval revoked automatically.": "Ảnh & video đã thay đổi sau khi duyệt - tự động thu hồi duyệt.",

  // Publish job errors (worker/domain/content.ts); upstream errors go through the patterns below
  "Content is no longer scheduled for publishing": "Nội dung không còn được lên lịch đăng",
  "integration_not_configured: Meta Graph API credentials are not set": "integration_not_configured: chưa đặt thông tin xác thực Meta Graph API",
  "Profile is not connected to an active Meta account": "Tài khoản chưa kết nối với tài khoản Meta đang hoạt động",
  "MEDIA_URL_SIGNING_KEY is not set; media cannot be shared with Meta": "Chưa đặt MEDIA_URL_SIGNING_KEY; không thể chia sẻ ảnh & video với Meta",
  "Instagram posts need an attached image or video": "Bài đăng Instagram cần đính kèm ảnh hoặc video",

  // Inbox: delivery error stored on a message, reasons API replies are unavailable
  "Meta did not return a message id": "Meta không trả về mã tin nhắn",
  ...REPLY_TEXTS,

  // Booking status hint (worker/routes/bookings.ts)
  "This booking is linked to a campaign enrollment. Record the completed service on the campaign page to calculate cashback.":
    "Lịch hẹn này gắn với một lượt đăng ký chiến dịch. Hãy ghi nhận dịch vụ đã hoàn thành ở trang chiến dịch để tính hoàn tiền.",

  // Eligibility checks stored on enrollments and returned by check-eligibility (shared/campaign.ts)
  ...ELIGIBILITY_TEXTS,

  // Anonymised customer name (worker/domain/customers.ts)
  "Erased customer": "Khách hàng đã xóa",

  // Audit log summaries written by the Worker
  "First owner account created": "Đã tạo tài khoản chủ tiệm đầu tiên",
  "Fictional demo dataset loaded": "Đã nạp bộ dữ liệu mẫu (hư cấu)",
};

export const VI_SERVER_PATTERNS: readonly ServerPattern[] = [
  // Generated follow-up tasks (worker/domain/tasks.ts)
  [/^Follow up: ([\s\S]+)$/, (m) => `Liên hệ lại: ${m[1]}`],
  [
    /^Personal one-to-one message only, on a consented channel \((.*)\)\. Log the contact on the customer record\.$/,
    (m) => `Chỉ nhắn riêng một-một, trên kênh khách đã đồng ý (${consentChannels(m[1])}). Ghi lại lần liên hệ trong hồ sơ khách hàng.`,
  ],
  // Manual posting tasks (worker/routes/content.ts, worker/seed/demo.ts)
  [/^Post "([\s\S]*)" on (.+)$/, (m) => `Đăng "${m[1]}" lên ${m[2]}`],
  [
    /^(Personal profile - post by hand\.|Profile not connected to an API - post by hand\.) Scheduled for (\S+)\. Use the approved caption exactly\.$/,
    (m) => `${MANUAL_POSTING_REASONS[m[1]]} Lịch đăng: ${viDateTime(m[2])}. Dùng đúng caption đã duyệt.`,
  ],
  // Integration status (worker/integrations/meta.ts)
  [/^Meta Graph API (\S+) \(app (.+)\)$/, (m) => `Meta Graph API ${m[1]} (ứng dụng ${m[2]})`],
  // Brand voice warnings in generation notes (worker/integrations/ai.ts)
  [/^Contains a word the brand voice avoids: "([\s\S]*)"$/, (m) => `Có từ mà giọng thương hiệu tránh dùng: "${m[1]}"`],
  [/^A caption exceeds (\d+) characters$/, (m) => `Có caption dài quá ${viNumber(m[1])} ký tự`],
  // Booking overlap warnings (worker/routes/bookings.ts)
  [
    /^(.+) already has (.+) at (\d{1,2}:\d{2})$/,
    (m) => (m[2] === "a booking" ? `${m[1]} đã có một lịch hẹn lúc ${m[3]}` : `${m[1]} đã có lịch với ${m[2]} lúc ${m[3]}`),
  ],
  // Metrics sync warnings (worker/domain/social.ts)
  [/^Insights unavailable: ([\s\S]+)$/, (m) => `Không lấy được số liệu Insights: ${translateError(m[1])}`],
  // Contact name of an inquiry created from a webhook (worker/domain/community.ts)
  [/^(Messenger|Instagram) user (\w+)$/, (m) => `Người dùng ${m[1]} ${m[2]}`],
  // Audit log summaries
  [/^Reason: ([\s\S]+)$/, (m) => `Lý do: ${m[1]}`],
  [/^Re-encrypted (\d+) value\(s\) with the current key$/, (m) => `Đã mã hóa lại ${viNumber(m[1])} giá trị bằng khóa hiện tại`],
  [/^Recomputed lookup hashes for (\d+) customer\(s\)$/, (m) => `Đã tính lại mã tra cứu cho ${viNumber(m[1])} khách hàng`],
  // integration.meta.connect_failed stores the thrown message; key configuration errors can surface there
  [
    /^(?:\S+ is not set\. Run "npm run keys:generate"|\S+ must be base64\.$|\S+ must decode to exactly 32 bytes|No encryption key matches key id )[\s\S]*$/,
    (m) => translateError(m[0]),
  ],
  // Shared with error messages: reply eligibility, eligibility checks, upstream errors on publish jobs
  ...REPLY_PATTERNS,
  ...ELIGIBILITY_PATTERNS,
  ...INTEGRATION_PATTERNS,
];
