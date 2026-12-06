import { describe, expect, it } from "vitest";
// Tests run without localStorage, so the interface language is the default: Vietnamese.
import { getLocale, humanize, t, tn } from "@/lib/i18n";
import { formatDate, formatDateTime, formatLongDay, formatMonthYear, formatRelative, formatShortDate, weekdayNamesMonFirst } from "@/lib/dates";
import { formatNumber, formatPlain, formatVND } from "@/lib/format";
import { pluralize } from "@/lib/utils";

describe("Vietnamese formatting", () => {
  it("defaults to Vietnamese", () => {
    expect(getLocale()).toBe("vi");
  });

  it("translates with placeholders and falls back to English", () => {
    expect(t("Save")).toBe("Lưu");
    expect(t("{from}–{to} of {total}", { from: 1, to: 20, total: 56 })).toBe("1–20 trên 56");
    expect(t("A sentence nobody translated")).toBe("A sentence nobody translated");
    expect(tn(3, "{n} customer", "{n} customers")).toBe("3 customers");
    expect(pluralize(1200, "customer")).toBe("1.200 khách hàng");
  });

  it("labels enum values", () => {
    expect(humanize("pending_verification")).toBe("Chờ xác minh");
    expect(humanize("instagram_dm")).toBe("Instagram DM");
    expect(humanize("something_new")).toBe("Something new");
  });

  it("formats dates day-first in studio time", () => {
    const iso = "2026-12-05T07:30:00.000Z"; // 14:30 in Ho Chi Minh City
    expect(formatDateTime(iso)).toBe("05/12/2026 14:30");
    expect(formatDate(iso)).toBe("05/12/2026");
    expect(formatShortDate(iso)).toBe("05/12");
    expect(formatLongDay("2026-12-05")).toBe("Thứ Bảy, 05 tháng 12, 2026");
    expect(formatMonthYear(2026, 11)).toBe("Tháng 12 năm 2026");
    expect(weekdayNamesMonFirst()).toEqual(["T2", "T3", "T4", "T5", "T6", "T7", "CN"]);
  });

  it("formats relative time", () => {
    const now = new Date("2026-12-05T12:00:00.000Z");
    expect(formatRelative("2026-12-05T09:00:00.000Z", now)).toBe("3 giờ trước");
    expect(formatRelative("2026-12-07T12:00:00.000Z", now)).toBe("còn 2 ngày");
    expect(formatRelative("2026-12-05T11:59:30.000Z", now)).toBe("vừa xong");
  });

  it("groups numbers the Vietnamese way", () => {
    expect(formatPlain(1234567)).toBe("1.234.567");
    expect(formatNumber(1234)).toBe("1.234");
    expect(formatVND(68000).replace(/\s/g, " ")).toBe("68.000 ₫");
  });
});
