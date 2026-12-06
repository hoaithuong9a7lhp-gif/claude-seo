/**
 * Vietnamese for messages the Worker sends in error responses ({ error: { message, details } }).
 * Exact messages go in VI_ERRORS; messages with variable parts go in VI_ERROR_PATTERNS.
 * VI_FIELDS names request fields shown in validation details ("display_name: Required").
 *
 * The helpers and the shared tables exported at the bottom are reused by ./server.ts for text
 * that the Worker sends both as an error and inside a successful response (eligibility checks,
 * reply eligibility, upstream errors stored on publish jobs).
 */
import type { ServerPattern } from "@/lib/i18n";
import { VI_ENUMS } from "./enums";
import { VI } from "./index";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const NUMBER = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 6 });
const DATE_TIME = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "1000000" -> "1.000.000", "0.3" -> "0,3". Non-numbers are returned unchanged. */
export function viNumber(value: string): string {
  const n = Number(value);
  return value.trim() !== "" && Number.isFinite(n) ? NUMBER.format(n) : value;
}

/** ISO timestamp -> "07/12/2026 19:30" in studio time. Unparseable input is returned unchanged. */
export function viDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p: Record<string, string> = {};
  for (const part of DATE_TIME.formatToParts(d)) p[part.type] = part.value;
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** Vietnamese label of a raw enum value ("draft" -> "Bản nháp"); unknown values stay as sent. */
export function enumLabel(value: string): string {
  return VI_ENUMS[value] ?? value;
}

/** "'draft' | 'active'" (zod list) -> "Bản nháp, Đang hoạt động". */
function enumList(joined: string): string {
  return joined
    .split(" | ")
    .map((v) => enumLabel(v.trim().replace(/^'(.*)'$/, "$1")))
    .join(", ");
}

function applyPatterns(text: string, patterns: readonly ServerPattern[]): string | null {
  for (const [re, render] of patterns) {
    const m = re.exec(text);
    if (m) return render(m);
  }
  return null;
}

/** Translates any Worker error message (also used for messages nested inside other messages). */
export function translateError(message: string): string {
  return VI_ERRORS[message] ?? VI[message] ?? applyPatterns(message, VI_ERROR_PATTERNS) ?? message;
}

// ---------------------------------------------------------------------------
// Record names passed to notFound() / assertInScope()
// ---------------------------------------------------------------------------

const RECORDS: Record<string, string> = {
  Record: "bản ghi",
  Booking: "lịch hẹn",
  Branch: "chi nhánh",
  Campaign: "chiến dịch",
  Collaboration: "hợp tác",
  "Connected account": "tài khoản đã kết nối",
  Content: "nội dung",
  Creator: "creator",
  Customer: "khách hàng",
  Enrollment: "lượt đăng ký",
  Event: "sự kiện",
  File: "tệp",
  Inquiry: "yêu cầu từ khách",
  Media: "ảnh & video",
  Payout: "khoản hoàn tiền",
  Role: "vai trò",
  Segment: "nhóm khách",
  Service: "dịch vụ",
  Setting: "cài đặt",
  "Social profile": "tài khoản mạng xã hội",
  Task: "việc",
  Template: "mẫu",
  User: "người dùng",
};

function recordName(what: string): string {
  return RECORDS[what] ?? VI[what]?.toLocaleLowerCase("vi") ?? what;
}

// ---------------------------------------------------------------------------
// Shared with ./server.ts
// ---------------------------------------------------------------------------

/** Eligibility check labels/details (shared/campaign.ts): error details and stored enrollment results. */
export const ELIGIBILITY_TEXTS: Record<string, string> = {
  "Campaign is active": "Chiến dịch đang hoạt động",
  "Campaign has not started": "Chiến dịch chưa bắt đầu",
  "Campaign has ended": "Chiến dịch đã kết thúc",
  "Slots available": "Còn suất",
  "Not already enrolled": "Chưa đăng ký tham gia",
  "New customer (no completed visits)": "Khách mới (chưa có lượt làm dịch vụ hoàn thành)",
  "No self-reported area on record": "Chưa có khu vực khách tự khai",
  "Marketing consent on record": "Đã có đồng ý nhận tin",
  "Valid referral code": "Mã giới thiệu hợp lệ",
  "No referral code provided": "Chưa nhập mã giới thiệu",
  "Unknown referral code": "Mã giới thiệu không tồn tại",
  "Customers cannot refer themselves": "Khách không thể tự giới thiệu chính mình",
  "Referral code (optional) is valid": "Mã giới thiệu (không bắt buộc) hợp lệ",
  "Agreed creator collaboration on record": "Đã có thỏa thuận hợp tác với creator",
};

export const ELIGIBILITY_PATTERNS: readonly ServerPattern[] = [
  [/^Customer type: (.+)$/, (m) => `Loại khách: ${m[1].split(" / ").map(enumLabel).join(" / ")}`],
  [/^Self-reported area in: (.+)$/, (m) => `Khu vực khách tự khai thuộc: ${m[1]}`],
  [/^Service category in: (.+)$/, (m) => `Danh mục dịch vụ thuộc: ${m[1].split(", ").map(enumLabel).join(", ")}`],
  [/^Campaign status is "(.*)"$/, (m) => `Trạng thái chiến dịch là "${enumLabel(m[1])}"`],
  [/^(\d+) of (\d+) slots remaining$/, (m) => `Còn ${viNumber(m[1])}/${viNumber(m[2])} suất`],
  [/^(\d+) completed visit\(s\) on record$/, (m) => `Đã có ${viNumber(m[1])} lượt làm dịch vụ hoàn thành`],
];

/** Why a conversation cannot be answered through the Meta API (worker/domain/community.ts). */
export const REPLY_TEXTS: Record<string, string> = {
  "This channel has no API replies - reply in the native app and log it here.": "Kênh này không trả lời qua API được - hãy trả lời trong ứng dụng gốc rồi ghi lại ở đây.",
  "Meta integration is not configured.": "Kết nối Meta chưa được cấu hình.",
  "The receiving Page / Instagram account is not connected.": "Trang / tài khoản Instagram nhận tin chưa được kết nối.",
  "No inbound message from this person yet.": "Người này chưa gửi tin nhắn nào.",
  "This conversation cannot be replied to through the API": "Không thể trả lời cuộc trò chuyện này qua API",
};

export const REPLY_PATTERNS: readonly ServerPattern[] = [
  [/^Outside the (\d+)-hour messaging window - wait for the customer to write again\.$/, (m) => `Đã quá thời hạn nhắn tin ${m[1]} giờ - hãy chờ khách nhắn lại.`],
];

/** Integration names used in notConfigured() / upstreamError(). Brand and API names stay as they are. */
const INTEGRATIONS: Record<string, string> = {
  "AI translation": "Dịch bằng AI",
  "R2 media storage": "Lưu trữ ảnh & video R2",
};

/** Hints passed to notConfigured(). */
const CONFIG_HINTS: Record<string, string> = {
  "Set META_APP_ID and META_APP_SECRET.": "Hãy đặt META_APP_ID và META_APP_SECRET.",
  "Set META_APP_ID and META_APP_SECRET, then connect the Page.": "Hãy đặt META_APP_ID và META_APP_SECRET, rồi kết nối Trang.",
  "Webhooks need META_APP_SECRET to verify signatures.": "Webhook cần META_APP_SECRET để xác minh chữ ký.",
  "Set AI_PROVIDER=anthropic and ANTHROPIC_API_KEY. Template mode cannot translate.": "Hãy đặt AI_PROVIDER=anthropic và ANTHROPIC_API_KEY. Chế độ mẫu soạn sẵn không dịch được.",
  "Bind an R2 bucket as MEDIA in wrangler.toml.": "Hãy gắn một bucket R2 với tên MEDIA trong wrangler.toml.",
  "Bind an R2 bucket as MEDIA.": "Hãy gắn một bucket R2 với tên MEDIA.",
};

/** Fixed second halves of upstreamError() messages ("Anthropic API: <message>"). */
const UPSTREAM: Record<string, string> = {
  "the API key was rejected": "khóa API bị từ chối",
  "rate limited, try again shortly": "đang bị giới hạn tần suất, hãy thử lại sau ít phút",
  "response was truncated (max_tokens)": "phản hồi bị cắt ngắn (max_tokens)",
  "response was not valid JSON": "phản hồi không phải JSON hợp lệ",
  "response did not match the expected schema": "phản hồi không đúng cấu trúc mong đợi",
  "Instagram posts require an image or video": "bài đăng Instagram cần có ảnh hoặc video",
  "Message was not sent": "tin nhắn chưa được gửi",
  "Meta did not return a message id": "Meta không trả về mã tin nhắn",
};

const UPSTREAM_PATTERNS: readonly ServerPattern[] = [
  [/^network error: ([\s\S]*)$/, (m) => `lỗi mạng: ${m[1]}`],
  [/^unexpected non-JSON response \(HTTP (\d+)\)$/, (m) => `phản hồi không phải JSON (HTTP ${m[1]})`],
  [/^media container (\w+)$/, (m) => `container media ở trạng thái ${m[1]}`],
];

function upstreamMessage(message: string): string {
  // Messages written by Meta or Anthropic themselves are shown as sent.
  return UPSTREAM[message] ?? applyPatterns(message, UPSTREAM_PATTERNS) ?? translateError(message);
}

/** notConfigured() and upstreamError() messages; also found in publish job errors. */
export const INTEGRATION_PATTERNS: readonly ServerPattern[] = [
  [
    /^(.+?) is not configured\. ([\s\S]+)$/,
    (m) => `${INTEGRATIONS[m[1]] ?? m[1]} chưa được cấu hình. ${CONFIG_HINTS[m[2]] ?? translateError(m[2])}`,
  ],
  [/^(Anthropic API|Meta Graph API|Meta Send API): ([\s\S]+)$/, (m) => `${m[1]}: ${upstreamMessage(m[2])}`],
];

// ---------------------------------------------------------------------------
// Zod defaults (zod 3.25, v3 English error map)
// ---------------------------------------------------------------------------

const ZOD_TYPES: Record<string, string> = {
  string: "văn bản",
  number: "số",
  integer: "số nguyên",
  float: "số thập phân",
  nan: "NaN",
  boolean: "giá trị đúng/sai",
  date: "ngày",
  bigint: "số nguyên lớn",
  symbol: "symbol",
  function: "hàm",
  undefined: "không có giá trị",
  null: "giá trị rỗng (null)",
  array: "danh sách",
  object: "đối tượng",
  unknown: "giá trị không xác định",
  promise: "promise",
  void: "void",
  never: "never",
  map: "map",
  set: "set",
};

const zodType = (t: string) => ZOD_TYPES[t] ?? t;

const STRING_BOUNDS: Record<string, string> = {
  "at least": "Cần ít nhất {n} ký tự",
  "at most": "Tối đa {n} ký tự",
  exactly: "Phải có đúng {n} ký tự",
  over: "Cần nhiều hơn {n} ký tự",
  under: "Cần ít hơn {n} ký tự",
};

const ARRAY_BOUNDS: Record<string, string> = {
  "at least": "Cần ít nhất {n} mục",
  "at most": "Tối đa {n} mục",
  exactly: "Phải có đúng {n} mục",
  "more than": "Cần nhiều hơn {n} mục",
  "less than": "Cần ít hơn {n} mục",
};

const NUMBER_BOUNDS: Record<string, string> = {
  "greater than or equal to": "Phải lớn hơn hoặc bằng {n}",
  "less than or equal to": "Phải nhỏ hơn hoặc bằng {n}",
  "greater than": "Phải lớn hơn {n}",
  "less than": "Phải nhỏ hơn {n}",
  "exactly equal to": "Phải bằng {n}",
  exactly: "Phải bằng {n}",
};

const fill = (template: string, n: string) => template.replace("{n}", viNumber(n));

const ZOD_PATTERNS: readonly ServerPattern[] = [
  [/^Expected integer, received float$/, () => "Phải là số nguyên"],
  [
    /^Expected (.+), received (\w+)$/,
    (m) =>
      m[1].includes("'")
        ? `Giá trị không hợp lệ (nhận được ${zodType(m[2])}). Chọn một trong: ${enumList(m[1])}`
        : `Sai kiểu dữ liệu: cần ${zodType(m[1])}, nhận được ${zodType(m[2])}`,
  ],
  [/^Invalid enum value\. Expected (.+), received '([\s\S]*)'$/, (m) => `Giá trị "${m[2]}" không hợp lệ. Chọn một trong: ${enumList(m[1])}`],
  [/^Invalid discriminator value\. Expected (.+)$/, (m) => `Giá trị phân loại không hợp lệ. Chọn một trong: ${enumList(m[1])}`],
  [/^Invalid literal value, expected (.+)$/, (m) => `Giá trị không hợp lệ, cần là ${m[1]}`],
  [/^Unrecognized key\(s\) in object: (.+)$/, (m) => `Có trường không được hỗ trợ: ${m[1]}`],
  [/^String must contain (at least|at most|exactly|over|under) (\d+) character\(s\)$/, (m) => fill(STRING_BOUNDS[m[1]], m[2])],
  [/^Array must contain (at least|at most|exactly|more than|less than) (\d+) element\(s\)$/, (m) => fill(ARRAY_BOUNDS[m[1]], m[2])],
  [
    /^(?:Number|BigInt) must be (greater than or equal to|less than or equal to|greater than|less than|exactly equal to|exactly) (-?[\d.e+]+)$/,
    (m) => fill(NUMBER_BOUNDS[m[1]], m[2]),
  ],
  [/^Number must be a multiple of (.+)$/, (m) => `Phải là bội số của ${viNumber(m[1])}`],
];

// ---------------------------------------------------------------------------
// Exact messages
// ---------------------------------------------------------------------------

export const VI_ERRORS: Record<string, string> = {
  // App shell, session, CSRF (worker/app.ts, worker/lib/errors.ts)
  "Sign in required": "Cần đăng nhập",
  "You do not have permission to do this": "Bạn không có quyền thực hiện thao tác này",
  "Missing X-Celie-Client header": "Thiếu header X-Celie-Client",
  "Cross-origin request rejected": "Yêu cầu từ nguồn khác bị từ chối",
  "Change your temporary password to continue": "Hãy đổi mật khẩu tạm để tiếp tục",
  "A referenced record does not exist": "Bản ghi được tham chiếu không tồn tại",
  "A record with the same unique value already exists": "Đã có bản ghi khác dùng giá trị này",
  "Unexpected server error": "Lỗi máy chủ không mong muốn",
  "Endpoint not found": "Không tìm thấy địa chỉ API",

  // Request validation (worker/lib/validation.ts)
  "Request body must be valid JSON": "Dữ liệu gửi lên phải là JSON hợp lệ",
  "Invalid request": "Yêu cầu không hợp lệ",
  "Invalid id": "Mã không hợp lệ",
  "Invalid date/time": "Ngày giờ không hợp lệ",
  "Use YYYY-MM-DD": "Dùng định dạng YYYY-MM-DD",
  "Only http(s) URLs": "Chỉ chấp nhận link http(s)",

  // Zod default messages without variables
  Required: "Bắt buộc",
  Invalid: "Không hợp lệ",
  "Invalid input": "Dữ liệu không hợp lệ",
  "Invalid email": "Email không hợp lệ",
  "Invalid url": "Link không hợp lệ",
  "Invalid uuid": "UUID không hợp lệ",
  "Invalid date": "Ngày không hợp lệ",
  "Invalid datetime": "Ngày giờ không hợp lệ",
  "Number must be finite": "Phải là số hữu hạn",
  "Invalid function arguments": "Tham số hàm không hợp lệ",
  "Invalid function return type": "Kiểu trả về của hàm không hợp lệ",
  "Intersection results could not be merged": "Không gộp được dữ liệu",

  // Sign-in, bootstrap, passwords (worker/routes/auth.ts, worker/lib/crypto.ts)
  "Set BOOTSTRAP_TOKEN (16+ chars) to create the first owner account": "Hãy đặt BOOTSTRAP_TOKEN (từ 16 ký tự) để tạo tài khoản chủ tiệm đầu tiên",
  "Invalid bootstrap token": "Mã khởi tạo (bootstrap token) không đúng",
  "Bootstrap is only available before the first account exists": "Chỉ khởi tạo được khi chưa có tài khoản nào",
  "Password does not meet the policy": "Mật khẩu chưa đạt yêu cầu",
  "Email or password is incorrect": "Email hoặc mật khẩu không đúng",
  "This account is disabled. Contact an administrator.": "Tài khoản này đã bị khóa. Hãy liên hệ quản trị viên.",
  "Current password is incorrect": "Mật khẩu hiện tại không đúng",
  "Choose a password different from the current one": "Hãy chọn mật khẩu khác mật khẩu hiện tại",
  "Use at least 12 characters.": "Dùng ít nhất 12 ký tự.",
  "Use at most 200 characters.": "Dùng tối đa 200 ký tự.",
  "Do not repeat a single character.": "Không dùng một ký tự lặp lại.",
  "Do not include your name or email.": "Không chứa tên hoặc email của bạn.",
  "This password is too common.": "Mật khẩu này quá phổ biến.",
  "Unrecognised ciphertext format.": "Định dạng dữ liệu mã hóa không nhận ra được.",

  // Users, roles, branches, settings (worker/routes/admin.ts, worker/domain/settings.ts)
  "Unknown role": "Vai trò không tồn tại",
  "Only an owner can grant the owner role": "Chỉ chủ tiệm mới cấp được vai trò chủ tiệm",
  "A user with this email already exists": "Đã có người dùng với email này",
  "Only an owner can modify an owner account": "Chỉ chủ tiệm mới sửa được tài khoản chủ tiệm",
  "You cannot disable yourself or change your own role": "Bạn không thể tự khóa tài khoản hoặc đổi vai trò của chính mình",
  "At least one active owner must remain": "Phải còn ít nhất một chủ tiệm đang hoạt động",
  "Only an owner can reset an owner's password": "Chỉ chủ tiệm mới đặt lại được mật khẩu của chủ tiệm",
  "Unknown permissions": "Quyền không tồn tại",
  "A role with this name already exists": "Đã có vai trò với tên này",
  "System roles are defined in code and cannot be edited. Create a custom role instead.": "Vai trò hệ thống được định nghĩa trong mã nguồn và không sửa được. Hãy tạo vai trò tùy chỉnh.",
  "System roles cannot be deleted": "Không xóa được vai trò hệ thống",
  "Reassign users before deleting this role": "Hãy chuyển người dùng sang vai trò khác trước khi xóa vai trò này",
  "Use upper-case letters, digits and _": "Dùng chữ in hoa, chữ số và dấu _",
  "The warning threshold must be lower than the blocking threshold": "Ngưỡng cảnh báo phải thấp hơn ngưỡng chặn",
  "Hashtags start with # and contain no spaces": "Hashtag phải bắt đầu bằng # và không có khoảng trắng",

  // Integrations and webhooks (worker/routes/integrations.ts, worker/integrations/*)
  "Payload too large": "Dữ liệu gửi lên quá lớn",
  "Invalid webhook signature": "Chữ ký webhook không hợp lệ",
  "Invalid JSON": "JSON không hợp lệ",
  "Webhook verification failed": "Xác minh webhook thất bại",
  "The AI provider declined this brief. Rephrase it or write the caption manually.": "Nhà cung cấp AI đã từ chối brief này. Hãy diễn đạt lại hoặc tự viết caption.",
  "Meta did not return a message id": "Meta không trả về mã tin nhắn",
  "Message was not sent": "Tin nhắn chưa được gửi",

  // Social profiles (worker/routes/profiles.ts, worker/domain/social.ts)
  "Personal Facebook/Instagram profiles must use account type 'personal'": "Tài khoản Facebook/Instagram cá nhân phải dùng loại tài khoản 'Cá nhân'",
  "Record when the profile owner authorized the studio to coordinate this personal profile (owner_authorization_at)":
    "Hãy ghi lại thời điểm chủ tài khoản cho phép tiệm phối hợp quản lý tài khoản cá nhân này (owner_authorization_at)",
  "Facebook Pages are business or creator accounts": "Trang Facebook phải là tài khoản Doanh nghiệp hoặc Creator",
  "Unlink the connected account before changing the platform": "Hãy hủy liên kết tài khoản đã kết nối trước khi đổi nền tảng",
  "The connected account is not active. Reconnect it with Facebook Login.": "Tài khoản đã kết nối không còn hoạt động. Hãy kết nối lại bằng Facebook Login.",
  "This profile is not connected through the Meta API. Record metrics manually instead.": "Tài khoản này chưa kết nối qua Meta API. Hãy nhập số liệu thủ công.",
  "Use HH:MM": "Dùng định dạng HH:MM",

  // Content (worker/routes/content.ts)
  "Unknown campaign": "Chiến dịch không tồn tại",
  "Archived content cannot be edited": "Không sửa được nội dung đã lưu trữ",
  "Only drafts can be deleted. Archive reviewed or published content instead.": "Chỉ xóa được bản nháp. Hãy lưu trữ nội dung đã duyệt hoặc đã đăng.",
  "Write at least one caption before submitting": "Hãy viết ít nhất một caption trước khi gửi duyệt",
  "Campaign content must carry a clear sponsorship disclosure": "Nội dung chiến dịch phải có công bố tài trợ rõ ràng",
  "Four-eyes rule: someone other than the author must approve this content": "Quy tắc hai người: người duyệt nội dung này phải khác người viết",
  "Only approved content can be scheduled": "Chỉ lên lịch được nội dung đã duyệt",
  "Schedule at least one minute in the future": "Hãy lên lịch muộn hơn hiện tại ít nhất một phút",
  "Unknown social profile in profile_ids": "Có tài khoản mạng xã hội không tồn tại trong profile_ids",
  "Instagram publishing needs at least one attached image or video": "Đăng lên Instagram cần đính kèm ít nhất một ảnh hoặc video",
  "Unschedule the content before archiving it": "Hãy hủy lịch đăng trước khi lưu trữ nội dung",
  "Unknown media id": "Mã ảnh & video không tồn tại",
  "Media with pending consent cannot be attached until consent is recorded": "Ảnh & video đang chờ đồng ý chỉ đính kèm được sau khi ghi nhận đồng ý",

  // Media library (worker/routes/media.ts)
  "Send the upload as multipart/form-data": "Hãy gửi tệp tải lên theo dạng multipart/form-data",
  "Missing file": "Thiếu tệp",
  "The file is empty": "Tệp trống",
  "Unsupported file type. Upload JPEG, PNG, WebP, GIF, MP4 or MOV.": "Định dạng tệp không được hỗ trợ. Hãy tải lên JPEG, PNG, WebP, GIF, MP4 hoặc MOV.",
  "Customer-submitted media must be marked 'consent obtained' or 'pending consent'": "Ảnh & video do khách gửi phải được đánh dấu 'Đã có đồng ý' hoặc 'Chờ đồng ý'",
  "This media is used by scheduled or published content": "Ảnh & video này đang được dùng trong nội dung đã lên lịch hoặc đã đăng",
  "Invalid or expired media link": "Link ảnh & video không hợp lệ hoặc đã hết hạn",

  // Calendar and analytics (worker/routes/calendar.ts, worker/routes/analytics.ts)
  "Provide from and to as YYYY-MM-DD": "Hãy nhập from và to theo dạng YYYY-MM-DD",
  "Range is limited to 100 days": "Khoảng thời gian tối đa là 100 ngày",
  "End must be after start": "Thời điểm kết thúc phải sau thời điểm bắt đầu",
  "Provide a valid from/to range (YYYY-MM-DD)": "Hãy nhập khoảng ngày from/to hợp lệ (YYYY-MM-DD)",
  "Range is limited to 400 days": "Khoảng thời gian tối đa là 400 ngày",

  // Community inbox (worker/routes/community.ts)
  "Enter the customer's first message": "Hãy nhập tin nhắn đầu tiên của khách",
  "API messages are always outbound replies": "Tin nhắn qua API luôn là tin trả lời gửi đi",
  "Message not found in this inquiry": "Không tìm thấy tin nhắn trong yêu cầu này",
  "Only your own internal notes can be deleted": "Bạn chỉ xóa được ghi chú nội bộ của mình",
  ...REPLY_TEXTS,

  // Customers (worker/routes/customers.ts, worker/domain/customers.ts)
  "Phone number is not valid": "Số điện thoại không hợp lệ",
  "Invalid phone number": "Số điện thoại không hợp lệ",
  "Email address is not valid": "Địa chỉ email không hợp lệ",
  "Invalid filter": "Bộ lọc không hợp lệ",
  "Choose two different customers": "Hãy chọn hai khách hàng khác nhau",
  "Both customers must exist": "Cả hai khách hàng phải tồn tại",
  "Use a 2-letter country code": "Dùng mã quốc gia 2 chữ cái",
  "Stay end must be on or after stay start": "Ngày kết thúc lưu trú không được trước ngày bắt đầu lưu trú",
  "Select at least one consented channel": "Hãy chọn ít nhất một kênh khách đã đồng ý",
  "Record how consent was given": "Hãy ghi lại cách khách đã đồng ý",
  "Consent evidence is required by CRM settings": "Cài đặt CRM yêu cầu có bằng chứng đồng ý",
  "A customer with the same phone, email or social handle already exists": "Đã có khách hàng trùng số điện thoại, email hoặc tài khoản mạng xã hội",
  "Erased records cannot be edited": "Không sửa được hồ sơ đã xóa vĩnh viễn",
  "Changing contact details requires the customers:pii permission": "Cần quyền customers:pii để đổi thông tin liên hệ",
  "Another customer already uses this phone or email": "Khách hàng khác đã dùng số điện thoại hoặc email này",
  "Select at least one channel": "Hãy chọn ít nhất một kênh",
  "Type the customer's display name exactly to confirm erasure": "Hãy gõ chính xác tên hiển thị của khách để xác nhận xóa vĩnh viễn",

  // Creators and collaborations (worker/routes/creators.ts)
  "Approved creators must keep the disclosure agreement. Pause or end the creator instead.": "Creator đã duyệt phải giữ cam kết công bố tài trợ. Hãy tạm dừng hoặc kết thúc creator.",
  "The creator must agree to clear sponsorship disclosure before approval": "Creator phải đồng ý công bố tài trợ rõ ràng trước khi được duyệt",
  "Add a short reason for the rejection": "Hãy thêm lý do từ chối ngắn gọn",
  "This creator has verified collaborations. End the creator instead, or clear their contact details.": "Creator này có hợp tác đã xác minh. Hãy kết thúc creator, hoặc xóa thông tin liên hệ của họ.",
  "Collaborations cannot include reviews or ratings (including Google reviews).": "Hợp tác không được bao gồm đánh giá hay chấm điểm (kể cả đánh giá Google).",
  "Only approved creators can have collaborations": "Chỉ creator đã duyệt mới có thể hợp tác",
  "The creator must agree to sponsorship disclosure first": "Creator phải đồng ý công bố tài trợ trước",
  "The enrollment belongs to a different campaign": "Lượt đăng ký này thuộc chiến dịch khác",
  "Deliverables can be recorded after the service is completed": "Chỉ ghi nhận nội dung cam kết sau khi dịch vụ hoàn thành",
  "Record the deliverable links before verifying": "Hãy ghi lại link nội dung cam kết trước khi xác minh",
  "Every sponsored post must show a clear disclosure. Ask the creator to add it, then verify again.": "Mỗi bài đăng được tài trợ phải có công bố tài trợ rõ ràng. Hãy nhờ creator bổ sung rồi xác minh lại.",
  "Explain what is missing": "Hãy giải thích phần còn thiếu",

  // Campaigns and enrollments (worker/routes/campaigns.ts, worker/domain/campaigns.ts, shared/campaign.ts)
  "Campaigns cannot require reviews or ratings (including Google reviews).": "Chiến dịch không được yêu cầu đánh giá hay chấm điểm (kể cả đánh giá Google).",
  "Use lowercase letters, digits and dashes": "Dùng chữ thường, chữ số và dấu gạch ngang",
  "Invalid eligibility criteria": "Điều kiện tham gia không hợp lệ",
  "Campaign economics are inconsistent": "Các mức tiền của chiến dịch không khớp nhau",
  "Amounts must be positive.": "Các số tiền phải là số dương.",
  "Effective price + max cashback cannot exceed the max eligible service value.": "Giá thực trả + hoàn tiền tối đa không được vượt quá giá trị dịch vụ tối đa.",
  "Campaign end must be after its start": "Ngày kết thúc chiến dịch phải sau ngày bắt đầu",
  "Ended campaigns cannot be edited": "Không sửa được chiến dịch đã kết thúc",
  "Cashback economics are locked once customers have enrolled": "Các mức hoàn tiền bị khóa khi đã có khách đăng ký",
  "Add a sponsorship disclosure before activating the campaign": "Hãy thêm công bố tài trợ trước khi kích hoạt chiến dịch",
  "The campaign end date has passed": "Ngày kết thúc chiến dịch đã qua",
  "The creator must be approved before enrolling": "Creator phải được duyệt trước khi đăng ký",
  "The creator has not agreed to sponsorship disclosure": "Creator chưa đồng ý công bố tài trợ",
  "The booking belongs to a different customer": "Lịch hẹn này thuộc về khách hàng khác",
  "The booking is already linked to an enrollment": "Lịch hẹn này đã gắn với một lượt đăng ký",
  "Customer is not eligible for this campaign": "Khách hàng không đủ điều kiện tham gia chiến dịch này",
  "The booking must belong to the enrolled customer": "Lịch hẹn phải thuộc về khách đã đăng ký",
  "Explain why the enrollment is rejected": "Hãy giải thích lý do từ chối lượt đăng ký",
  "Record the completed service before verifying": "Hãy ghi nhận dịch vụ đã hoàn thành trước khi xác minh",
  "This campaign requires a verified creator collaboration": "Chiến dịch này yêu cầu có hợp tác với creator đã xác minh",
  "Verify the creator's agreed deliverables first (Creators -> Collaborations)": "Hãy xác minh nội dung cam kết của creator trước (Creator -> Hợp tác)",
  "Cashback has already been paid for this enrollment": "Đã chi hoàn tiền cho lượt đăng ký này",
  "This customer is already enrolled in the campaign": "Khách hàng này đã đăng ký tham gia chiến dịch",
  "Another enrollment took this slot at the same moment. Please try again.": "Một lượt đăng ký khác vừa lấy suất này cùng lúc. Hãy thử lại.",
  "All campaign slots are taken": "Chiến dịch đã hết suất",
  ...ELIGIBILITY_TEXTS,

  // Cashback (worker/routes/cashback.ts)
  "The enrollment must be verified before cashback can be approved": "Lượt đăng ký phải được xác minh trước khi duyệt hoàn tiền",
  "The person who approved this cashback cannot also record its payment": "Người đã duyệt khoản hoàn tiền này không thể đồng thời ghi nhận việc chi trả",
  "The confirmed amount does not match the approved cashback amount": "Số tiền xác nhận không khớp với số tiền hoàn đã duyệt",
  "Payment date cannot be in the future": "Ngày chi không thể ở tương lai",

  // Bookings and services (worker/routes/bookings.ts)
  "from must be YYYY-MM-DD": "Tham số from phải có dạng YYYY-MM-DD",
  "to must be YYYY-MM-DD": "Tham số to phải có dạng YYYY-MM-DD",
  "Choose a service or enter a service name": "Hãy chọn dịch vụ hoặc nhập tên dịch vụ",

  // Daily tasks and templates (worker/routes/tasks.ts)
  "date must be YYYY-MM-DD": "Ngày (date) phải có dạng YYYY-MM-DD",
  "Use an in-app path such as /customers": "Dùng đường dẫn trong ứng dụng, ví dụ /customers",
  "Only task managers can assign tasks to others": "Chỉ người quản lý việc mới giao được việc cho người khác",
  "Assignee must be an active user": "Người thực hiện phải là người dùng đang hoạt động",
  "This task is assigned to someone else": "Việc này đã được giao cho người khác",
  "Only task managers can reassign tasks": "Chỉ người quản lý việc mới giao lại được việc",
  "Generated tasks can only be edited by task managers": "Chỉ người quản lý việc mới sửa được việc tạo tự động",
  "Generated tasks cannot be deleted; mark them skipped instead": "Không xóa được việc tạo tự động; hãy đánh dấu bỏ qua",
  "You can only delete your own tasks": "Bạn chỉ xóa được việc của mình",
  "Weekly templates need a weekday": "Mẫu hằng tuần cần chọn thứ trong tuần",
  "The manual posting template is required for human-operated profiles; disable it instead": "Mẫu đăng bài thủ công là bắt buộc cho các tài khoản do người vận hành; hãy tắt mẫu thay vì xóa",
};

// ---------------------------------------------------------------------------
// Messages with variable parts
// ---------------------------------------------------------------------------

export const VI_ERROR_PATTERNS: readonly ServerPattern[] = [
  // notFound(what)
  [/^(.+) not found$/, (m) => `Không tìm thấy ${recordName(m[1])}`],
  // invalidTransition(from, to); "edited" and "deleted" are actions, not statuses
  [
    /^Cannot change status from "(.*)" to "(.*)"$/,
    (m) =>
      m[2] === "edited"
        ? `Không thể sửa khi trạng thái là "${enumLabel(m[1])}"`
        : m[2] === "deleted"
          ? `Không thể xóa khi trạng thái là "${enumLabel(m[1])}"`
          : `Không thể chuyển trạng thái từ "${enumLabel(m[1])}" sang "${enumLabel(m[2])}"`,
  ],
  // notConfigured(), upstreamError()
  ...INTEGRATION_PATTERNS,
  // worker/lib/rbac.ts
  [/^Missing permission: (.+)$/, (m) => `Thiếu quyền: ${m[1]}`],
  // worker/routes/auth.ts
  [/^Too many failed attempts\. Try again after (.+)$/, (m) => `Đăng nhập sai quá nhiều lần. Hãy thử lại sau ${viDateTime(m[1])}`],
  // worker/lib/db.ts
  [/^Invalid boolean: ([\s\S]*)$/, (m) => `Giá trị đúng/sai không hợp lệ: ${m[1]}`],
  // worker/routes/media.ts
  [/^Files are limited to ([\d.]+) MB$/, (m) => `Tệp tối đa ${viNumber(m[1])} MB`],
  // worker/lib/crypto.ts (configuration_error)
  [
    /^(.+?) is not set\. Run "npm run keys:generate" and add it to \.dev\.vars or wrangler secrets\.$/,
    (m) => `${m[1]} chưa được đặt. Hãy chạy "npm run keys:generate" rồi thêm vào .dev.vars hoặc wrangler secrets.`,
  ],
  [/^(.+?) must be base64\.$/, (m) => `${m[1]} phải ở dạng base64.`],
  [/^(.+?) must decode to exactly 32 bytes \(got (\d+)\)\.$/, (m) => `${m[1]} phải giải mã ra đúng 32 byte (hiện là ${m[2]}).`],
  [
    /^No encryption key matches key id (.+)\. Was DATA_ENCRYPTION_KEY rotated without setting DATA_ENCRYPTION_KEY_PREVIOUS\?$/,
    (m) => `Không có khóa mã hóa nào khớp mã khóa ${m[1]}. Có phải DATA_ENCRYPTION_KEY đã được thay mà chưa đặt DATA_ENCRYPTION_KEY_PREVIOUS?`,
  ],
  // worker/domain/customers.ts, worker/routes/customers.ts
  [/^Both records are enrolled in "([\s\S]*)"\. Cancel one enrollment before merging\.$/, (m) => `Cả hai hồ sơ đều đã đăng ký "${m[1]}". Hãy hủy một lượt đăng ký trước khi gộp.`],
  [/^No marketing consent recorded for (.+)\. Only service messages are allowed\.$/, (m) => `Chưa có đồng ý nhận tin qua ${enumLabel(m[1])}. Chỉ được gửi tin nhắn dịch vụ.`],
  // worker/routes/profiles.ts
  [/^This (\w+) cannot be linked to a (\w+) profile$/, (m) => `Không thể liên kết ${enumLabel(m[1])} với tài khoản ${enumLabel(m[2])}`],
  // worker/routes/campaigns.ts
  [/^(\d+) slots are already in use; total slots cannot be lower$/, (m) => `Đã dùng ${viNumber(m[1])} suất; tổng số suất không thể thấp hơn`],
  [/^Service category "(.*)" is not eligible for this campaign$/, (m) => `Danh mục dịch vụ "${enumLabel(m[1])}" không áp dụng cho chiến dịch này`],
  // worker/routes/content.ts
  [
    /^This looks like a duplicate of "([\s\S]*)" \(similarity (\d+)%\)\. Rewrite it before submitting\.$/,
    (m) => `Nội dung này có vẻ trùng với "${m[1]}" (giống ${m[2]}%). Hãy viết lại trước khi gửi duyệt.`,
  ],
  [/^(.+) is not active$/, (m) => `${m[1]} hiện không hoạt động`],
  // Reply eligibility and campaign eligibility (also shown outside errors)
  ...REPLY_PATTERNS,
  ...ELIGIBILITY_PATTERNS,
  // zod defaults with numbers or value lists
  ...ZOD_PATTERNS,
];

// ---------------------------------------------------------------------------
// Request fields (zod schema keys in worker/routes, worker/domain, shared/campaign.ts)
// ---------------------------------------------------------------------------

export const VI_FIELDS: Record<string, string> = {
  // Common
  branch_id: "Chi nhánh",
  status: "Trạng thái",
  notes: "Ghi chú",
  reason: "Lý do",
  name: "Tên",
  title: "Tiêu đề",
  description: "Mô tả",
  display_name: "Tên hiển thị",
  email: "Email",
  phone: "Điện thoại",
  zalo: "Zalo",
  tags: "Thẻ",
  category: "Danh mục",
  priority: "Độ ưu tiên",
  source: "Nguồn",
  channel: "Kênh",
  channels: "Kênh",
  type: "Loại",
  url: "Link",
  language: "Ngôn ngữ",
  languages: "Ngôn ngữ",
  date: "Ngày",
  limit: "Số lượng",

  // Sign-in
  token: "Mã khởi tạo",
  password: "Mật khẩu",
  current_password: "Mật khẩu hiện tại",
  new_password: "Mật khẩu mới",

  // Users, roles, branches, key rotation
  role_id: "Vai trò",
  unlock: "Mở khóa",
  permissions: "Quyền",
  code: "Mã chi nhánh",
  address: "Địa chỉ",
  district: "Quận/huyện",
  city: "Thành phố",
  opening_date: "Ngày khai trương",
  after_id: "Bắt đầu sau mã",

  // Settings
  persona: "Chân dung thương hiệu",
  tone: "Giọng điệu",
  keywords: "Từ khóa",
  avoid_words: "Từ cần tránh",
  emoji_policy: "Mức dùng emoji",
  default_hashtags: "Hashtag mặc định",
  signature: "Chữ ký",
  "signature.vi": "Chữ ký (tiếng Việt)",
  "signature.en": "Chữ ký (tiếng Anh)",
  "signature.zh": "Chữ ký (tiếng Trung)",
  max_caption_length: "Độ dài caption tối đa",
  require_distinct_approver: "Người duyệt phải khác người viết",
  require_disclosure_for_campaign_content: "Bắt buộc công bố tài trợ cho nội dung chiến dịch",
  duplicate_warn_threshold: "Ngưỡng cảnh báo trùng lặp",
  duplicate_block_threshold: "Ngưỡng chặn trùng lặp",
  studio_name: "Tên tiệm",
  public_phone: "Số điện thoại công khai",
  opening_hours: "Giờ mở cửa",
  booking_url: "Link đặt lịch",
  instagram_handle: "Tài khoản Instagram",
  facebook_url: "Link Facebook",
  generate_daily: "Tự tạo việc hằng ngày",
  verification_due_soon_hours: "Báo sắp đến hạn xác minh trước (giờ)",
  follow_up_batch_limit: "Số việc liên hệ lại tối đa mỗi ngày",
  default_follow_up_days: "Số ngày liên hệ lại mặc định",
  require_consent_evidence: "Bắt buộc có bằng chứng đồng ý",

  // Integrations
  redirect_after: "Trang quay về sau khi kết nối",
  integration_account_id: "Tài khoản đã kết nối",

  // Content
  pillar: "Trụ cột nội dung",
  format: "Định dạng",
  primary_language: "Ngôn ngữ chính",
  caption_vi: "Caption tiếng Việt",
  caption_en: "Caption tiếng Anh",
  caption_zh: "Caption tiếng Trung",
  hashtags: "Hashtag",
  call_to_action: "Lời kêu gọi hành động",
  campaign_id: "Chiến dịch",
  requires_disclosure: "Cần công bố tài trợ",
  sponsorship_disclosure: "Công bố tài trợ",
  generation_mode: "Cách tạo",
  ai_provider: "Nhà cung cấp AI",
  ai_model: "Mô hình AI",
  generation_brief: "Brief tạo nội dung",
  brief: "Brief",
  text: "Văn bản",
  texts: "Văn bản",
  from: "Ngôn ngữ gốc",
  to: "Ngôn ngữ đích",
  exclude_id: "Mã loại trừ",
  comment: "Nhận xét",
  scheduled_at: "Thời gian",
  profile_ids: "Tài khoản đăng",
  media_ids: "Ảnh & video",

  // Daily tasks and templates
  task_date: "Ngày thực hiện",
  assigned_to: "Giao cho",
  link_path: "Đường dẫn",
  related_entity_type: "Loại đối tượng liên quan",
  related_entity_id: "Đối tượng liên quan",
  recurrence: "Lặp lại",
  weekday: "Thứ trong tuần",
  assignee_role_id: "Vai trò thực hiện",
  assignee_user_id: "Người thực hiện",
  target_count: "Số lượng mục tiêu",
  only_when_pending: "Chỉ tạo khi có việc chờ",
  enabled: "Bật",
  sort_order: "Thứ tự",

  // Customers, consent, segments
  customer_type: "Loại khách",
  social_handle: "Tài khoản mạng xã hội",
  preferred_language: "Ngôn ngữ ưa dùng",
  self_reported_area: "Khu vực khách tự khai",
  country: "Quốc gia",
  stay_start: "Ngày bắt đầu lưu trú",
  stay_end: "Ngày kết thúc lưu trú",
  acquisition_source: "Nguồn khách",
  acquisition_detail: "Chi tiết nguồn khách",
  preferences: "Sở thích",
  lead_status: "Trạng thái khách",
  data_source: "Nguồn dữ liệu",
  next_follow_up_at: "Ngày liên hệ lại",
  marketing_consent: "Đồng ý nhận tin",
  consent_channels: "Kênh đã đồng ý",
  consent_source: "Cách khách đồng ý",
  consent_evidence: "Bằng chứng đồng ý",
  referral_code_used: "Mã giới thiệu đã dùng",
  allow_duplicate: "Cho phép trùng",
  action: "Thao tác",
  evidence: "Bằng chứng",
  purpose: "Mục đích",
  duplicate_id: "Hồ sơ trùng",
  requested_via: "Yêu cầu từ",
  confirm_display_name: "Xác nhận tên hiển thị",
  filters: "Bộ lọc",
  lead_statuses: "Trạng thái khách",
  acquisition_sources: "Nguồn khách",
  consent_channel: "Kênh đã đồng ý",
  areas: "Khu vực",
  created_after: "Tạo từ ngày",
  created_before: "Tạo đến ngày",
  has_completed_booking: "Đã có lịch hẹn hoàn thành",
  follow_up_due: "Đến hạn liên hệ lại",

  // Campaigns, eligibility, enrollments
  slug: "Đường dẫn (slug)",
  starts_at: "Bắt đầu",
  ends_at: "Kết thúc",
  total_slots: "Tổng số suất",
  max_service_value: "Giá trị dịch vụ tối đa",
  effective_price: "Giá thực trả",
  max_cashback: "Hoàn tiền tối đa",
  eligibility_criteria: "Điều kiện tham gia",
  disclosure_text: "Nội dung công bố tài trợ",
  terms: "Điều khoản",
  verification_window_days: "Thời hạn xác minh (ngày)",
  requires_creator_verification: "Cần xác minh hợp tác với creator",
  referral_enabled: "Cho phép giới thiệu",
  economics: "Các mức tiền",
  new_customers_only: "Chỉ khách mới",
  customer_types: "Loại khách",
  allowed_areas: "Khu vực được tham gia",
  eligible_service_categories: "Danh mục dịch vụ áp dụng",
  requires_marketing_consent: "Cần đồng ý nhận tin",
  requires_referral_code: "Cần mã giới thiệu",
  requires_creator_collaboration: "Cần hợp tác với creator",
  service_value: "Giá trị dịch vụ",
  customer_id: "Khách hàng",
  referral_code: "Mã giới thiệu",
  service_category: "Danh mục dịch vụ",
  creator_id: "Creator",
  booking_id: "Lịch hẹn",
  service_date: "Ngày làm dịch vụ",
  decision: "Quyết định",

  // Creators and collaborations
  primary_platform: "Nền tảng chính",
  handle: "Tên tài khoản",
  profile_url: "Link tài khoản",
  follower_count: "Số người theo dõi",
  follower_count_source: "Nguồn số người theo dõi",
  audience_area: "Khu vực khách",
  niches: "Lĩnh vực",
  contact: "Liên hệ",
  payout_details: "Thông tin nhận hoàn tiền",
  application_notes: "Ghi chú ứng tuyển",
  disclosure_agreed: "Đồng ý công bố tài trợ",
  enrollment_id: "Lượt đăng ký",
  agreed_deliverables: "Nội dung cam kết",
  quantity: "Số lượng",
  agreement_summary: "Tóm tắt thỏa thuận",
  agreed_at: "Ngày thỏa thuận",
  disclosure_required: "Bắt buộc công bố tài trợ",
  links: "Link",
  posted_at: "Ngày đăng",
  disclosure_confirmed: "Đã xác nhận công bố tài trợ",

  // Bookings and services
  service_id: "Dịch vụ",
  service_name: "Tên dịch vụ",
  duration_min: "Thời lượng (phút)",
  technician: "Kỹ thuật viên",
  price_quoted: "Giá báo",
  price_final: "Giá cuối",
  name_en: "Tên tiếng Anh",
  price: "Giá",
  active: "Đang hoạt động",

  // Cashback
  method: "Phương thức",
  payment_reference: "Mã giao dịch",
  paid_at: "Ngày chi",
  confirm_amount: "Xác nhận số tiền",

  // Community inbox
  contact_name: "Tên liên hệ",
  subject: "Chủ đề",
  first_message: "Tin nhắn đầu tiên",
  body: "Nội dung",
  social_profile_id: "Tài khoản mạng xã hội",
  mode: "Cách ghi",
  send_via: "Gửi qua",
  direction: "Chiều tin nhắn",
  mark_pending: "Đánh dấu chờ khách",

  // Media
  alt_text: "Văn bản thay thế (alt)",
  caption: "Caption",
  usage_rights: "Quyền sử dụng",
  rights_note: "Ghi chú quyền sử dụng",
  width: "Chiều rộng",
  height: "Chiều cao",

  // Social profiles and metrics
  platform: "Nền tảng",
  account_owner: "Chủ tài khoản",
  owner_authorization_at: "Thời điểm chủ tài khoản cho phép",
  account_type: "Loại tài khoản",
  target_community: "Cộng đồng hướng tới",
  assigned_operator_id: "Người vận hành",
  content_schedule: "Lịch đăng",
  days: "Ngày trong tuần",
  times: "Giờ đăng",
  posts_per_week: "Số bài mỗi tuần",
  internal_notes: "Ghi chú nội bộ",
  metric_date: "Ngày số liệu",
  followers: "Người theo dõi",
  reach: "Lượt tiếp cận",
  impressions: "Lượt hiển thị",
  engagements: "Tương tác",
  profile_views: "Lượt xem tài khoản",

  // Calendar
  event_type: "Loại sự kiện",
  all_day: "Cả ngày",
};
