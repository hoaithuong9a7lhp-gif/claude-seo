/**
 * Offline caption templates (MOCK mode). These are human-written trilingual starting points filled
 * with the brief and brand-voice settings - they are not AI output and are labelled as such in the
 * API response and the UI. Every draft still goes through human review.
 */
import type { ContentLanguage, ContentPillar } from "../../shared/constants";

type LangTemplates = Record<ContentLanguage, string>;

export const PILLAR_TEMPLATES: Record<ContentPillar, LangTemplates[]> = {
  local_lifestyle: [
    {
      vi: "Tân Phú buổi sáng có mùi cà phê sữa đá và tiếng xe rộn ràng ☕ Ở Celie, tụi mình thích những điều nhỏ xinh của khu phố - hôm nay là: {topic}.\n\nGhé chơi, ngồi xuống, để đôi tay được nghỉ ngơi một chút nhé.",
      en: "Tan Phu mornings smell like iced milk coffee and sound like scooters ☕ At Celie we love the small, lovely things about our neighbourhood - today it's: {topic}.\n\nCome by, sit down, and give your hands a little break.",
      zh: "新富郡的早晨，是冰奶咖啡的香气和摩托车的喧闹 ☕ 在 Celie，我们喜欢街坊里那些小小的美好——今天想分享的是：{topic}。\n\n欢迎过来坐坐，让双手也好好休息一下。",
    },
    {
      vi: "Một góc Sài Gòn rất riêng của tụi mình 🌿 {topic}.\nBạn có địa điểm nào quanh Tân Phú muốn giới thiệu không? Kể Celie nghe với!",
      en: "Our own little corner of Saigon 🌿 {topic}.\nGot a favourite spot around Tan Phu? Tell us about it!",
      zh: "属于我们的西贡小角落 🌿 {topic}。\n你在新富郡附近有私藏的好去处吗？告诉 Celie 吧！",
    },
  ],
  nail_inspiration: [
    {
      vi: "Cảm hứng tuần này: {topic} 💅\nTông màu retro, form móng gọn gàng, hoàn thiện tỉ mỉ từng chi tiết. Lưu lại để lần tới mang cho thợ xem nhé!",
      en: "This week's inspiration: {topic} 💅\nRetro tones, clean shapes, every detail finished by hand. Save this one for your next appointment!",
      zh: "本周灵感：{topic} 💅\n复古色调、利落甲型，每个细节都手工完成。先收藏，下次来店给美甲师看吧！",
    },
    {
      vi: "Đỏ cherry, kem bơ hay xanh ô-liu? 🍒 {topic}.\nBình luận màu bạn muốn thử tiếp theo nha.",
      en: "Cherry red, butter cream or olive green? 🍒 {topic}.\nTell us in the comments which shade you'd try next.",
      zh: "樱桃红、奶油黄还是橄榄绿？🍒 {topic}。\n在评论里告诉我们你下一次想试哪个颜色。",
    },
  ],
  founder_story: [
    {
      vi: "Chuyện của Celie ✨ {topic}.\nTiệm được làm nên từ những điều tụi mình tin: dụng cụ sạch sẽ, sự tử tế và thật lòng với từng vị khách.",
      en: "The Celie story ✨ {topic}.\nThe studio is built on what we believe in: clean tools, kindness, and honesty with every guest.",
      zh: "Celie 的故事 ✨ {topic}。\n这家店建立在我们坚持的信念上：干净的工具、真诚的服务，以及对每位客人的用心。",
    },
    {
      vi: "Từ một ý tưởng nhỏ đến tiệm móng mang phong cách retro giữa Tân Phú 🗝️ {topic}.\nCảm ơn bạn đã đồng hành cùng tụi mình từ những ngày đầu.",
      en: "From a small idea to a retro nail studio in the middle of Tan Phu 🗝️ {topic}.\nThank you for being with us from the very beginning.",
      zh: "从一个小小的想法，到新富郡里的一家复古美甲店 🗝️ {topic}。\n谢谢你从一开始就陪伴着我们。",
    },
  ],
  campaign: [
    {
      vi: "{topic} 🍒\nChương trình {campaign} dành cho những vị khách đầu tiên của tiệm - số suất có hạn. Chi tiết và điều kiện xem ở link trong bio.",
      en: "{topic} 🍒\n{campaign} is open to our very first guests - limited slots. Details and conditions via the link in bio.",
      zh: "{topic} 🍒\n{campaign} 现已向首批客人开放——名额有限。详情与条件请见主页链接。",
    },
    {
      vi: "Bạn muốn trở thành một trong những vị khách đầu tiên của Celie? 💌 {topic}.\nĐăng ký trước, tụi mình sẽ liên hệ lại khi có suất.",
      en: "Want to be one of Celie's first guests? 💌 {topic}.\nRegister your interest and we'll get back to you when a slot opens.",
      zh: "想成为 Celie 的首批客人吗？💌 {topic}。\n先登记，有名额时我们会联系你。",
    },
  ],
  customer_education: [
    {
      vi: "Mẹo chăm móng từ Celie 📌 {topic}.\nGiữ móng khỏe là bước đầu để bộ móng đẹp bền lâu.",
      en: "Nail care tip from Celie 📌 {topic}.\nHealthy nails are the first step to a manicure that lasts.",
      zh: "Celie 护甲小贴士 📌 {topic}。\n健康的指甲是美甲持久的第一步。",
    },
    {
      vi: "Hỏi nhanh - đáp gọn 🧴 {topic}.\nCòn thắc mắc gì về gel, sơn thường hay dưỡng móng? Nhắn tin cho Celie nhé.",
      en: "Quick Q&A 🧴 {topic}.\nQuestions about gel, regular polish or nail care? Send Celie a message.",
      zh: "快问快答 🧴 {topic}。\n关于凝胶、普通甲油或护甲还有疑问？欢迎私信 Celie。",
    },
  ],
  announcement: [
    {
      vi: "Thông báo từ Celie 📣 {topic}.",
      en: "News from Celie 📣 {topic}.",
      zh: "Celie 公告 📣 {topic}。",
    },
    {
      vi: "Có tin vui nè 🎀 {topic}.\nTheo dõi Celie để không bỏ lỡ cập nhật mới nhất.",
      en: "Good news 🎀 {topic}.\nFollow Celie so you don't miss the next update.",
      zh: "好消息 🎀 {topic}。\n关注 Celie，不错过最新动态。",
    },
  ],
};

export const PILLAR_HASHTAGS: Record<ContentPillar, string[]> = {
  local_lifestyle: ["#TanPhu", "#SaigonLife"],
  nail_inspiration: ["#NailInspo", "#RetroNails"],
  founder_story: ["#SmallBusiness", "#CelieStory"],
  campaign: ["#TheFirstCelieGirls"],
  customer_education: ["#NailCare"],
  announcement: ["#CelieNews"],
};

export function ctaText(lang: ContentLanguage, bookingUrl: string): string {
  if (bookingUrl) return { vi: `Đặt lịch: ${bookingUrl}`, en: `Book: ${bookingUrl}`, zh: `预约：${bookingUrl}` }[lang];
  return { vi: "Nhắn tin cho Celie để đặt lịch.", en: "Message us to book.", zh: "私信我们预约。" }[lang];
}
