import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Inbox, MessageSquarePlus, Radio, Send, StickyNote, UserRound } from "lucide-react";
import { CUSTOMER_LANGUAGES, INQUIRY_CHANNELS, INQUIRY_STATUSES, PRIORITIES, type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, humanize, t, tServer } from "@/lib/i18n";
import { PageHeader } from "@/components/data/PageHeader";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { FormField, FormGrid } from "@/components/data/FormField";
import { DateText } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { apiGet, apiList, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { useUserOptions } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn, initials } from "@/lib/utils";
import { CHANNEL_LABELS, type InquiryDetail, type InquiryMessage, type InquiryRow } from "./types";

const STATUS_TABS = [
  { value: "open", label: humanize("open") },
  { value: "pending", label: humanize("pending") },
  { value: "resolved", label: humanize("resolved") },
  { value: "spam", label: humanize("spam") },
  { value: "all", label: t("All") },
];

export default function CommunityPage() {
  const { can } = useAuth();
  const users = useUserOptions();
  const list = useListQuery<InquiryRow>("/inquiries", {
    defaults: { status: "open" },
    pageSize: 30,
    mapParams: ({ id: _selected, ...rest }) => {
      if (rest.status === "all") delete rest.status;
      return rest;
    },
  });
  const p = list.params;
  const [searchParams, setSearchParams] = useSearchParams();
  const selected = searchParams.get("id");
  const [creating, setCreating] = useState(false);

  const select = (id: string | null) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("id", id);
        else next.delete("id");
        return next;
      },
      { replace: true },
    );

  const statusValue = p.status ?? "open";

  return (
    <>
      <PageHeader
        eyebrow={t("Social")}
        title={t("Community inbox")}
        description={t("Messages from the Page, Instagram, Zalo, the website and walk-ins. Every reply is written by a person.")}
        actions={
          can("community:reply") ? (
            <Button variant="outline" onClick={() => setCreating(true)}>
              <MessageSquarePlus /> {t("Log an inquiry")}
            </Button>
          ) : undefined
        }
      />
      <Notice tone="policy" className="mb-4">
        {t("Replies are one-to-one. Bulk or unsolicited messaging is not supported.")}
      </Notice>

      <div className="grid min-h-[560px] overflow-hidden rounded-md border border-border bg-surface lg:grid-cols-[22rem_minmax(0,1fr)]">
        {/* Thread list */}
        <div className={cn("flex min-w-0 flex-col border-border lg:border-r", selected && "hidden lg:flex")}>
          <div className="space-y-2 border-b border-border p-3">
            <Tabs value={statusValue} onValueChange={(v) => list.setParam("status", v === "open" ? undefined : v)}>
              <TabsList className="gap-3">
                {STATUS_TABS.map((tab) => (
                  <TabsTrigger key={tab.value} value={tab.value} className="text-xs">
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <FilterBar
              className="[&>*]:min-w-0"
              q={p.q}
              onQueryChange={(v) => list.setParam("q", v)}
              searchPlaceholder={t("Search name or subject…")}
              filters={[
                { key: "channel", label: t("channels"), value: p.channel, options: enumOptions(INQUIRY_CHANNELS, CHANNEL_LABELS), onChange: (v) => list.setParam("channel", v) },
                {
                  key: "assigned_to",
                  label: t("assignees"),
                  value: p.assigned_to,
                  options: [{ value: "me", label: t("Assigned to me") }, { value: "unassigned", label: t("Unassigned") }, ...(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name }))],
                  onChange: (v) => list.setParam("assigned_to", v),
                },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
            {list.isLoading ? (
              <div className="space-y-2 p-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-14" />
                ))}
              </div>
            ) : list.rows.length === 0 ? (
              <EmptyState icon={<Inbox />} title={statusValue === "open" ? t("Inbox clear") : t("No conversations here")} className="py-16" />
            ) : (
              <ul className="divide-y divide-border">
                {list.rows.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => select(r.id)}
                      className={cn(
                        "flex w-full gap-3 px-3 py-2.5 text-left hover:bg-accent/60",
                        selected === r.id && "bg-accent shadow-[inset_2px_0_0_var(--color-cherry)]",
                      )}
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-cream-dark text-[11px] font-semibold text-espresso">
                        {initials(r.contact_name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn("truncate text-sm", r.status === "open" ? "font-semibold" : "font-medium")}>{r.contact_name}</span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">{formatRelative(r.last_message_at)}</span>
                        </span>
                        <span className="block truncate text-[12px] text-muted-foreground">{r.subject || r.preview || t("No subject")}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-subtle">
                          {CHANNEL_LABELS[r.channel] ?? r.channel}
                          {r.priority === "high" && <span className="font-medium text-danger">· {humanize("high")}</span>}
                          {r.assigned_to_name && <span>· {r.assigned_to_name}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {list.meta && list.meta.total_pages > 1 && (
            <div className="border-t border-border px-3 pb-2">
              <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} />
            </div>
          )}
        </div>

        {/* Thread */}
        <div className={cn("min-w-0", !selected && "hidden lg:block")}>
          {selected ? (
            <Thread id={selected} onBack={() => select(null)} />
          ) : (
            <EmptyState icon={<Inbox />} title={t("Select a conversation")} description={t("Pick a thread on the left to read and reply.")} className="h-full py-24" />
          )}
        </div>
      </div>

      <NewInquiryDialog open={creating} onOpenChange={setCreating} onCreated={(id) => select(id)} />
    </>
  );
}

function Thread({ id, onBack }: { id: string; onBack: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const users = useUserOptions();
  const canReply = can("community:reply");
  const { data, isLoading, error } = useQuery({ queryKey: ["inquiry", id], queryFn: () => apiGet<InquiryDetail>(`/inquiries/${id}`), refetchInterval: 30_000 });
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [data?.messages.length]);

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiPatch<InquiryRow>(`/inquiries/${id}`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["inquiry", id] });
      void qc.invalidateQueries({ queryKey: ["/inquiries"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => notifyError(e, t("Could not update the conversation")),
  });

  if (isLoading) {
    return (
      <div className="space-y-3 p-5">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24" />
        <Skeleton className="ml-auto h-16 w-2/3" />
      </div>
    );
  }
  if (error || !data) return <EmptyState title={t("This conversation could not be loaded")} description={error instanceof Error ? error.message : undefined} className="py-24" />;

  const rawReason = data.api_unavailable_reason ?? data.reason ?? null;
  const apiReason = rawReason ? tServer(rawReason) : null;

  return (
    <div className="flex h-full max-h-[calc(100vh-12rem)] min-h-[560px] flex-col">
      <header className="space-y-2 border-b border-border px-4 py-3">
        <div className="flex items-start gap-2">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={onBack} aria-label={t("Back to conversations")}>
            <ArrowLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold">{data.contact_name}</h2>
            <p className="truncate text-xs text-muted-foreground">
              {CHANNEL_LABELS[data.channel] ?? data.channel}
              {data.language ? ` · ${LANGUAGE_LABELS[data.language as CustomerLanguage] ?? data.language}` : ""}
              {data.subject ? ` · ${data.subject}` : ""}
            </p>
          </div>
          <StatusBadge status={data.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectField
            aria-label={t("Status")}
            className="h-7 w-32 text-xs"
            value={data.status}
            disabled={!canReply || patch.isPending}
            onValueChange={(v) => v && patch.mutate({ status: v })}
            options={enumOptions(INQUIRY_STATUSES)}
          />
          <SelectField
            aria-label={t("Priority")}
            className="h-7 w-28 text-xs"
            value={data.priority}
            disabled={!canReply || patch.isPending}
            onValueChange={(v) => v && patch.mutate({ priority: v })}
            options={enumOptions(PRIORITIES)}
          />
          <SelectField
            aria-label={t("Assignee")}
            className="h-7 w-40 text-xs"
            value={data.assigned_to}
            emptyLabel={t("Unassigned")}
            disabled={!canReply || patch.isPending}
            onValueChange={(v) => patch.mutate({ assigned_to: v ?? null })}
            options={(users.data ?? []).map((u) => ({ value: u.id, label: u.display_name }))}
          />
          <CustomerLink inquiry={data} disabled={!canReply} onLink={(customerId) => patch.mutate({ customer_id: customerId })} />
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-background/60 px-4 py-4 scrollbar-thin" aria-live="polite">
        {data.messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("No messages yet.")}</p>
        ) : (
          data.messages.map((m) => <MessageBubble key={m.id} m={m} />)
        )}
        <div ref={endRef} />
      </div>

      {canReply ? (
        <Composer inquiryId={id} canSendViaApi={data.can_send_via_api} apiReason={apiReason} channel={data.channel} />
      ) : (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">{t("Your role can read this inbox but not reply.")}</p>
      )}
    </div>
  );
}

function MessageBubble({ m }: { m: InquiryMessage }) {
  if (m.direction === "note") {
    return (
      <div className="mx-auto max-w-[85%] rounded-md border border-dashed border-ochre/50 bg-ochre-50 px-3 py-2 text-[13px]">
        <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-medium text-warning">
          <StickyNote className="size-3" /> {t("Internal note")} · {m.author_name ?? t("Staff")}
        </div>
        <p className="whitespace-pre-wrap">{m.body}</p>
        <div className="mt-1 text-[10.5px] text-muted-foreground">{formatDateTime(m.created_at)}</div>
      </div>
    );
  }
  const inbound = m.direction === "inbound";
  return (
    <div className={cn("flex", inbound ? "justify-start" : "justify-end")}>
      <div className={cn("max-w-[80%] rounded-lg px-3 py-2 text-[13.5px]", inbound ? "rounded-bl-xs border border-border bg-surface" : "rounded-br-xs bg-espresso text-cream")}>
        <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
        <div className={cn("mt-1 flex flex-wrap items-center gap-x-1.5 text-[10.5px]", inbound ? "text-muted-foreground" : "text-cream/70")}>
          <span>{formatDateTime(m.created_at)}</span>
          {!inbound && <span>· {m.author_name ?? t("Staff")}</span>}
          {!inbound && m.delivery === "meta_api" && (
            <span className="inline-flex items-center gap-0.5">
              · <Radio className="size-2.5" /> {m.delivery_status === "sent" ? t("Sent via Meta") : m.delivery_status === "failed" ? t("Meta delivery failed") : "Meta"}
            </span>
          )}
          {!inbound && m.delivery === "logged_manual" && <span>· {t("Logged — sent in the native app")}</span>}
        </div>
        {m.delivery_status === "failed" && m.error && <div className="mt-1 rounded-xs bg-danger/90 px-1.5 py-0.5 text-[11px] text-cream">{m.error}</div>}
      </div>
    </div>
  );
}

function Composer({ inquiryId, canSendViaApi, apiReason, channel }: { inquiryId: string; canSendViaApi: boolean; apiReason: string | null; channel: string }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [body, setBody] = useState("");
  const [via, setVia] = useState<"meta_api" | "manual_log">(canSendViaApi ? "meta_api" : "manual_log");

  useEffect(() => {
    setVia(canSendViaApi ? "meta_api" : "manual_log");
  }, [canSendViaApi, inquiryId]);
  useEffect(() => setBody(""), [inquiryId]);

  const send = useMutation({
    mutationFn: () =>
      apiPost<InquiryMessage>(`/inquiries/${inquiryId}/messages`, mode === "note" ? { direction: "note", body: body.trim() } : { direction: "outbound", body: body.trim(), send_via: via }),
    onSuccess: (m) => {
      setBody("");
      void qc.invalidateQueries({ queryKey: ["inquiry", inquiryId] });
      void qc.invalidateQueries({ queryKey: ["/inquiries"] });
      if (m && m.delivery_status === "failed") notifyError(new Error(m.error ?? t("Meta rejected the message")), t("Message not delivered"));
      else notifySuccess(mode === "note" ? t("Note added") : via === "meta_api" ? t("Reply sent via Meta") : t("Reply logged"));
    },
    onError: (e) => notifyError(e, t("Could not send")),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (body.trim()) send.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-2 border-t border-border px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <Tabs value={mode} onValueChange={(v) => setMode(v as "reply" | "note")}>
          <TabsList className="border-b-0">
            <TabsTrigger value="reply" className="text-xs">
              {t("Reply")}
            </TabsTrigger>
            <TabsTrigger value="note" className="text-xs">
              {t("Internal note")}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {mode === "reply" && (
          <div className="flex items-center gap-3 text-xs" role="radiogroup" aria-label={t("How was this reply sent?")}>
            <label className={cn("flex items-center gap-1.5", !canSendViaApi && "cursor-not-allowed opacity-50")} title={!canSendViaApi ? apiReason ?? undefined : undefined}>
              <input type="radio" name="via" className="accent-cherry" checked={via === "meta_api"} disabled={!canSendViaApi} onChange={() => setVia("meta_api")} />
              {t("Send via Meta API")}
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="via" className="accent-cherry" checked={via === "manual_log"} onChange={() => setVia("manual_log")} />
              {t("I replied in the app — log it")}
            </label>
          </div>
        )}
      </div>
      <Textarea
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={2000}
        placeholder={mode === "note" ? t("Visible to staff only.") : via === "meta_api" ? t("Write a reply to this person…") : t("Paste the reply you sent so the thread stays complete…")}
        aria-label={mode === "note" ? t("Internal note") : t("Reply")}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && body.trim()) {
            e.preventDefault();
            send.mutate();
          }
        }}
        className={cn(mode === "note" && "border-dashed bg-ochre-50/40")}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11.5px] text-muted-foreground">
          {mode === "note"
            ? t("Notes are never sent to the customer.")
            : canSendViaApi
              ? t("Meta allows replies within 24 hours of the person's last message.")
              : (apiReason ?? t("{channel} replies happen in the native app; log them here.", { channel: CHANNEL_LABELS[channel] ?? t("This channel") }))}
        </p>
        <Button type="submit" size="sm" loading={send.isPending} disabled={!body.trim()}>
          {mode === "note" ? (
            <>
              <StickyNote /> {t("Add note")}
            </>
          ) : via === "meta_api" ? (
            <>
              <Send /> {t("Send")}
            </>
          ) : (
            t("Log reply")
          )}
        </Button>
      </div>
    </form>
  );
}

interface CustomerOption {
  id: string;
  full_name?: string;
  display_name?: string;
  name?: string;
  customer_type?: string;
}

function CustomerLink({ inquiry, disabled, onLink }: { inquiry: InquiryDetail; disabled: boolean; onLink: (id: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const results = useQuery({
    queryKey: ["/customers", { q, page_size: "8", purpose: "link" }],
    queryFn: () => apiList<CustomerOption>("/customers", { q, page_size: 8 }),
    enabled: open && q.trim().length >= 2,
    retry: false,
  });
  if (inquiry.customer_id) {
    return (
      <span className="inline-flex items-center gap-1 text-xs">
        <UserRound className="size-3.5 text-muted-foreground" />
        <Link to={`/customers/${inquiry.customer_id}`} className="text-cherry hover:underline">
          {inquiry.customer_name ?? t("Customer record")}
        </Link>
        {!disabled && (
          <button type="button" className="ml-1 text-muted-foreground hover:text-foreground" onClick={() => onLink(null)} aria-label={t("Unlink customer")}>
            ×
          </button>
        )}
      </span>
    );
  }
  if (disabled) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 text-xs">
          <UserRound /> {t("Link customer")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search customers…")} autoFocus className="h-8" />
        <ul className="mt-2 max-h-56 overflow-y-auto">
          {q.trim().length < 2 ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">{t("Type at least 2 characters.")}</li>
          ) : results.isLoading ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">{t("Searching…")}</li>
          ) : results.error ? (
            <li className="px-2 py-1.5 text-xs text-danger">{t("Customer search is unavailable.")}</li>
          ) : (results.data?.data ?? []).length === 0 ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">{t("No matches. Create the customer in the CRM first.")}</li>
          ) : (
            (results.data?.data ?? []).map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                  onClick={() => {
                    onLink(c.id);
                    setOpen(false);
                  }}
                >
                  {c.full_name ?? c.display_name ?? c.name ?? c.id}
                  {c.customer_type && <span className="ml-1 text-xs text-muted-foreground">· {humanize(c.customer_type)}</span>}
                </button>
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function NewInquiryDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ channel: "walk_in", contact_name: "", subject: "", language: "vi", body: "" });
  useEffect(() => {
    if (open) setF({ channel: "walk_in", contact_name: "", subject: "", language: "vi", body: "" });
  }, [open]);
  const create = useMutation({
    mutationFn: () =>
      apiPost<{ id: string }>("/inquiries", {
        channel: f.channel,
        contact_name: f.contact_name.trim(),
        subject: f.subject.trim() || null,
        language: f.language,
        body: f.body.trim(),
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["/inquiries"] });
      notifySuccess(t("Inquiry logged"));
      onOpenChange(false);
      if (r?.id) onCreated(r.id);
    },
    onError: (e) => notifyError(e, t("Could not log the inquiry")),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t("Log an inquiry")}</DialogTitle>
          <DialogDescription>{t("For questions that arrive by phone, in person, by email or in an app without an integration. Record what the person asked.")}</DialogDescription>
        </DialogHeader>
        <FormGrid>
          <FormField label={t("Channel")} htmlFor="ni-channel">
            <SelectField id="ni-channel" value={f.channel} onValueChange={(v) => setF({ ...f, channel: v ?? "other" })} options={enumOptions(INQUIRY_CHANNELS, CHANNEL_LABELS)} />
          </FormField>
          <FormField label={t("Language")} htmlFor="ni-lang">
            <SelectField id="ni-lang" value={f.language} onValueChange={(v) => setF({ ...f, language: v ?? "vi" })} options={enumOptions(CUSTOMER_LANGUAGES, LANGUAGE_LABELS)} />
          </FormField>
          <FormField label={t("Contact name")} htmlFor="ni-name" required className="sm:col-span-2">
            <Input id="ni-name" value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} maxLength={120} />
          </FormField>
          <FormField label={t("Subject")} htmlFor="ni-subject" className="sm:col-span-2">
            <Input id="ni-subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={200} placeholder={t("e.g. Gel removal price")} />
          </FormField>
          <FormField label={t("What did they ask?")} htmlFor="ni-body" required className="sm:col-span-2">
            <Textarea id="ni-body" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={2000} />
          </FormField>
        </FormGrid>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!f.contact_name.trim() || !f.body.trim()}>
            {t("Log inquiry")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
