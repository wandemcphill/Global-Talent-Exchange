import React, { useMemo, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { InboxItem } from "@/components/gtex/InboxItem";
import { Empty, Loading, PageHeader } from "@/components/gtex/ui";
import { api } from "@/lib/api";
import { useActiveClub, useClubCommunications, useRefreshOwner } from "@/lib/owner";
import { useRealtimeTopics } from "@/lib/realtime";
import {
  Inbox,
  Clock,
  Users,
  AlertTriangle,
  Search,
  Handshake,
  Calendar,
  Archive,
  CheckCheck,
  MessageSquare,
  Megaphone,
  Shield,
  Send,
  CheckCircle2,
  Sparkles,
  UserCheck,
  Compass,
  Wifi,
} from "lucide-react";

const CATEGORIES = [
  { key: "all", label: "All Items", icon: Inbox },
  { key: "requests", label: "Requests", icon: Users },
  { key: "deadlines", label: "Deadlines", icon: Clock },
  { key: "staff_recommendations", label: "Staff", icon: Users },
  { key: "player_issues", label: "Player Matters", icon: AlertTriangle },
  { key: "scouting_reports", label: "Scouting", icon: Search },
  { key: "negotiations", label: "Negotiations", icon: Handshake },
  { key: "scheduling", label: "Scheduling", icon: Calendar },
  { key: "archive", label: "Archive", icon: Archive },
];

type CommsDestination =
  | "inbox"
  | "direct"
  | "staff_room"
  | "squad_room"
  | "meetings"
  | "decisions"
  | "announcements"
  | "archive";

export default function InboxPage() {
  const [searchParams] = useSearchParams();
  const initialStatus = searchParams.get("status") || "open";
  const initialCategory = searchParams.get("category") || "all";
  const queryClubId = searchParams.get("club_id");
  const initialUnreadOnly = searchParams.get("unread_only") === "true";
  const initialTab = (searchParams.get("tab") as CommsDestination) || "inbox";

  const [destinationState, setDestination] = useState<CommsDestination>(
    initialCategory === "archive" ? "archive" : initialTab
  );
  const [status, setStatus] = useState(initialStatus);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [unreadOnly, setUnreadOnly] = useState(initialUnreadOnly);

  const { clubs, active } = useActiveClub();
  const [selectedClubId, setSelectedClubId] = useState<string>(
    queryClubId || (active?.club_id ? active.club_id : "all")
  );
  // "All Clubs" is an explicit scope: never silently fall back to the active club for private comms.
  const effectiveClubId = selectedClubId !== "all" ? selectedClubId : undefined;
  const commsOnly = ["direct", "staff_room", "squad_room", "meetings", "announcements", "decisions"].includes(
    destinationState
  );
  const needsClub = !effectiveClubId && commsOnly;
  const destination: CommsDestination = needsClub ? ("scope" as CommsDestination) : destinationState;
  const refresh = useRefreshOwner();

  const { data: summary } = useQuery({
    queryKey: ["owner-comms-summary", clubs.length],
    enabled: clubs.length > 1,
    queryFn: async () => (await api.get("/owner/communications/summary")).data,
  });

  // Direct conversations & rooms state
  const [activeThreadId, setActiveThreadId] = useState<string>("staff:first_team_manager");
  const senderRole = "owner" as const; // Sender identity is verified by the server; the client cannot impersonate staff.
  const [draftMessage, setDraftMessage] = useState<string>("");
  const [roomDraft, setRoomDraft] = useState<string>("");
  const [busyAction, setBusyAction] = useState<boolean>(false);

  // Meeting composer state
  const [meetingTitle, setMeetingTitle] = useState<string>("");
  const [meetingType, setMeetingType] = useState<string>("boardroom");
  const [meetingAgenda, setMeetingAgenda] = useState<string>("");

  // Announcement composer state
  const [annTitle, setAnnTitle] = useState<string>("");
  const [annBody, setAnnBody] = useState<string>("");
  const navigate = useNavigate();
  const [annAudience, setAnnAudience] = useState<string>("all_club");
  const [annToNewsroom, setAnnToNewsroom] = useState<boolean>(true);
  const [annToCommunity, setAnnToCommunity] = useState<boolean>(false);
  const [peopleFilter, setPeopleFilter] = useState<string>("");
  const [commsSearch, setCommsSearch] = useState<string>("");
  const [includeArchived, setIncludeArchived] = useState<boolean>(false);
  const [olderByThread, setOlderByThread] = useState<Record<string, { messages: any[]; hasMore: boolean; nextBeforeSeq: number | null }>>({});
  const [loadingOlder, setLoadingOlder] = useState<boolean>(false);

  const isArchiveCategory = selectedCategory === "archive" || destination === "archive";
  const effectiveStatus = isArchiveCategory ? "archived" : status;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["inbox", effectiveStatus, selectedCategory, selectedClubId, unreadOnly],
    queryFn: async () => {
      const params: any = {
        status: effectiveStatus,
      };
      if (selectedClubId !== "all") {
        params.club_id = selectedClubId;
      }
      if (unreadOnly) {
        params.unread_only = true;
      }
      if (selectedCategory !== "all" && selectedCategory !== "archive") {
        params.category = selectedCategory;
      }
      const res = await api.get("/owner/inbox", { params });
      return res.data;
    },
  });

  const { data: commsData, refetch: refetchComms } = useClubCommunications(effectiveClubId, {
    search: commsSearch.trim() || undefined,
    includeArchived,
  });

  const { connected: commsLive } = useRealtimeTopics(
    effectiveClubId ? [`owner_comms:club:${effectiveClubId}`] : [],
    () => {
      refetchComms();
      refresh();
    },
    () => {
      refetchComms();
    },
    Boolean(effectiveClubId)
  );

  const items: any[] = data?.items || [];
  const counts = data?.counts || {};
  const commsCounts = commsData?.counts || {};
  const directThreads: any[] = commsData?.direct_threads || [];
  const staffContacts: any[] = commsData?.staff_contacts || [];
  const playerContacts: any[] = commsData?.player_contacts || [];
  const staffRoomFeed: any[] = commsData?.staff_room || [];
  const squadRoomFeed: any[] = commsData?.squad_room || [];
  const meetingsList: any[] = commsData?.meetings || [];
  const announcementsList: any[] = commsData?.announcements || [];
  const dilemma = commsData?.requests_decisions?.boardroom_dilemma || null;
  const recruitmentAssignments: any[] = commsData?.recruitment_assignments || [];
  const clubCulture: any = commsData?.club_culture || null;
  const searchResults: any[] = commsData?.search_results || [];

  const currentThread =
    directThreads.find((t) => t.thread_id === activeThreadId || t.thread_key === activeThreadId) ||
    directThreads[0] ||
    null;

  const activeStaffContact = useMemo(() => {
    const key = currentThread?.thread_key || activeThreadId;
    return (
      staffContacts.find((sc) => sc.contact_id === key || sc.thread_id === activeThreadId) ||
      null
    );
  }, [staffContacts, currentThread, activeThreadId]);

  const currentThreadMessages = useMemo(() => {
    if (!currentThread) return [];
    const older = olderByThread[currentThread.thread_id]?.messages || [];
    const byId = new Map<string, any>();
    [...older, ...(currentThread.messages || [])].forEach((m: any) => byId.set(m.id, m));
    return Array.from(byId.values()).sort((a, b) => (a.seq || 0) - (b.seq || 0));
  }, [currentThread, olderByThread]);

  const currentHasMore = currentThread
    ? olderByThread[currentThread.thread_id]?.hasMore ?? Boolean(currentThread.has_more)
    : false;
  const currentNextBefore = currentThread
    ? olderByThread[currentThread.thread_id]?.nextBeforeSeq ?? currentThread.next_before_seq ?? null
    : null;

  const filteredStaffContacts = useMemo(() => {
    const q = peopleFilter.trim().toLowerCase();
    if (!q) return staffContacts;
    return staffContacts.filter((sc) =>
      `${sc.name || ""} ${sc.title || ""} ${sc.department || ""}`.toLowerCase().includes(q)
    );
  }, [staffContacts, peopleFilter]);

  const filteredPlayerContacts = useMemo(() => {
    const q = peopleFilter.trim().toLowerCase();
    if (!q) return playerContacts;
    return playerContacts.filter((pc) =>
      `${pc.name || ""} ${pc.position || ""} ${pc.squad_status || ""}`.toLowerCase().includes(q)
    );
  }, [playerContacts, peopleFilter]);

  const handleLoadOlderThreadMessages = async () => {
    if (!effectiveClubId || !currentThread || !currentNextBefore || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const { data: page } = await api.get(
        `/owner/clubs/${effectiveClubId}/communications/threads/${currentThread.thread_id}/messages`,
        { params: { before_seq: currentNextBefore, limit: 30 } }
      );
      setOlderByThread((prev) => {
        const existing = prev[currentThread.thread_id]?.messages || [];
        const byId = new Map<string, any>();
        [...(page.messages || []), ...existing].forEach((m: any) => byId.set(m.id, m));
        return {
          ...prev,
          [currentThread.thread_id]: {
            messages: Array.from(byId.values()),
            hasMore: Boolean(page.has_more),
            nextBeforeSeq: page.next_before_seq ?? null,
          },
        };
      });
    } catch {
      toast.error("Unable to load older thread messages");
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleMarkThreadRead = async () => {
    if (!effectiveClubId || !currentThread) return;
    try {
      await api.post(`/owner/clubs/${effectiveClubId}/communications/threads/${currentThread.thread_id}/read`);
      refetchComms();
      refresh();
    } catch {
      toast.error("Failed to mark thread read");
    }
  };

  const handleArchiveThread = async () => {
    if (!effectiveClubId || !currentThread) return;
    const nextArchived = !currentThread.archived_at;
    try {
      await api.post(
        `/owner/clubs/${effectiveClubId}/communications/threads/${currentThread.thread_id}/archive`,
        undefined,
        { params: { archived: nextArchived } }
      );
      toast.success(nextArchived ? "Conversation archived" : "Conversation restored");
      refetchComms();
      refresh();
    } catch {
      toast.error("Failed to update archive state");
    }
  };

  const handleThreadActionPayload = (payload: any) => {
    if (!payload) return;
    if (payload.action_type === "open_tab" && payload.tab) {
      setDestination(payload.tab as CommsDestination);
    } else if (payload.action_type === "open_route" && payload.route) {
      navigate(payload.route);
    }
  };

  const handleSendDirectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveClubId || !draftMessage.trim() || busyAction) return;
    setBusyAction(true);
    try {
      const targetThreadId = currentThread?.thread_id || activeThreadId;
      const res = await api.post(`/owner/clubs/${effectiveClubId}/communications/messages`, {
        thread_id: targetThreadId,
        message: draftMessage.trim(),
        sender_role: senderRole,
        topic: "general",
      });
      setDraftMessage("");
      toast.success(`Message delivered${res.data?.reply_message?.sender_name ? ` · reply from ${res.data.reply_message.sender_name}` : ""}`);
      refetchComms();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Failed to send message");
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendRoomMessage = async (roomKey: "room:staff" | "room:squad") => {
    if (!effectiveClubId || !roomDraft.trim() || busyAction) return;
    setBusyAction(true);
    try {
      await api.post(`/owner/clubs/${effectiveClubId}/communications/messages`, {
        thread_id: roomKey,
        message: roomDraft.trim(),
        sender_role: senderRole,
      });
      setRoomDraft("");
      toast.success(roomKey === "room:squad" ? "Address delivered to the Squad Room" : "Directive posted to the Staff Room");
      refetchComms();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Failed to post to room");
    } finally {
      setBusyAction(false);
    }
  };

  const handleConveneMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveClubId || !meetingTitle.trim() || busyAction) return;
    setBusyAction(true);
    try {
      await api.post(`/owner/clubs/${effectiveClubId}/communications/meetings`, {
        title: meetingTitle.trim(),
        meeting_type: meetingType,
        agenda: meetingAgenda.trim(),
        convene_now: true,
      });
      setMeetingTitle("");
      setMeetingAgenda("");
      toast.success("Club meeting convened and minutes recorded");
      refetchComms();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Failed to convene meeting");
    } finally {
      setBusyAction(false);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveClubId || !annTitle.trim() || !annBody.trim() || busyAction) return;
    setBusyAction(true);
    try {
      const res = await api.post(`/owner/clubs/${effectiveClubId}/communications/announcements`, {
        title: annTitle.trim(),
        body: annBody.trim(),
        audience: annAudience,
        publish_to_newsroom: annToNewsroom,
        also_post_to_community: annToCommunity,
      });
      setAnnTitle("");
      setAnnBody("");
      toast.success(
        res.data?.newsroom_article
          ? "Official communiqué published to Club & syndicated to GTEX Newsroom!"
          : "Official club announcement published!"
      );
      refetchComms();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Failed to publish announcement");
    } finally {
      setBusyAction(false);
    }
  };

  const handleResolveDilemma = async (choiceId: string) => {
    if (!effectiveClubId || busyAction) return;
    setBusyAction(true);
    try {
      const res = await api.post(`/owner/clubs/${effectiveClubId}/briefing/resolve-dilemma`, {
        choice_id: choiceId,
      });
      toast.success(res.data?.outcome || "Boardroom decision ratified!");
      refetchComms();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Decision failed");
    } finally {
      setBusyAction(false);
    }
  };

  const handleResolveMeeting = async (meetingId: string, resolutionId: string) => {
    if (!effectiveClubId || busyAction) return;
    setBusyAction(true);
    try {
      const res = await api.post(`/owner/clubs/${effectiveClubId}/communications/meetings/${meetingId}/resolve`, {
        resolution_id: resolutionId,
        owner_note: "Executive ratification from Boardroom Negotiation.",
      });
      toast.success(res.data?.resolution_applied?.summary || "Boardroom meeting resolution ratified!");
      refetchComms();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Failed to resolve meeting");
    } finally {
      setBusyAction(false);
    }
  };

  const handleTriggerProactiveSync = async () => {
    if (!effectiveClubId || busyAction) return;
    setBusyAction(true);
    try {
      const res = await api.post(`/owner/clubs/${effectiveClubId}/communications/proactive-sync`);
      const count = Number(res.data?.proactive_messages_delivered || 0);
      toast.success(
        count > 0
          ? `${count} proactive staff update(s) delivered to your threads`
          : "All department heads are up to date for this World Day"
      );
      refetchComms();
      refresh();
    } catch {
      toast.error("Unable to sync proactive staff communications");
    } finally {
      setBusyAction(false);
    }
  };

  const DESTINATIONS: Array<{ id: CommsDestination; label: string; icon: any; badge?: number }> = [
    { id: "inbox", label: "1. Inbox", icon: Inbox, badge: counts.unread || commsCounts.inbox_unread },
    { id: "direct", label: "2. Direct Threads", icon: MessageSquare, badge: commsCounts.direct_unread },
    { id: "staff_room", label: "3. Staff Room", icon: Shield },
    { id: "squad_room", label: "4. Squad Room", icon: Users },
    { id: "meetings", label: "5. Meetings", icon: Calendar, badge: commsCounts.scheduled_meetings },
    { id: "decisions", label: "6. Requests & Decisions", icon: Handshake, badge: commsCounts.open_decisions },
    { id: "announcements", label: "7. Announcements", icon: Megaphone, badge: commsCounts.announcements },
    { id: "archive", label: "8. Archive", icon: Archive, badge: counts.archive || commsCounts.archived },
  ];

  return (
    <div data-testid="inbox-page" className="space-y-6">
      <PageHeader
        title="Command, Threads & Decisions"
        sub="Persistent communication network connecting Club Owners, First-Team Managers, Executive Staff, and Squad Players with real permissions and actionable decisions."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/app/governance"
              className="rounded-[10px] border border-[#2E4A73] bg-[#162742] px-3 py-1.5 text-xs font-bold text-[#F2F5FA] hover:border-[#D4AF37]/60"
            >
              Authority
            </Link>
            <Link
              to="/app/campus"
              className="flex items-center gap-1 rounded-[10px] border border-[#22C58B]/35 bg-[#22C58B]/10 px-3 py-1.5 text-xs font-bold text-[#22C58B]"
            >
              <Compass className="w-3.5 h-3.5" /> 3D Campus
            </Link>
            {/* Club Filter */}
            {clubs.length > 1 && (
              <select
                value={selectedClubId}
                onChange={(e) => setSelectedClubId(e.target.value)}
                className="rounded-[10px] border border-[#1E3250] bg-[#050B14] px-2.5 py-1.5 text-xs text-[#F2F5FA] focus:border-[#D4AF37] focus:outline-none"
              >
                <option value="all">All Clubs</option>
                {clubs.map((c) => (
                  <option key={c.club_id} value={c.club_id}>
                    {c.club_name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              data-testid="inbox-filter-unread"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly((current) => !current)}
              className={`flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                unreadOnly
                  ? "border-[#D4AF37] bg-[#D4AF37] text-[#08111E]"
                  : "border-[#1E3250] bg-[#050B14] text-[#9BAAC2] hover:text-[#F2F5FA]"
              }`}
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Unread only
            </button>

            {/* Status Toggles (hidden in archive view) */}
            {!isArchiveCategory && (
              <div className="flex gap-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-1">
                {["open", "resolved", "all"].map((s) => (
                  <button
                    key={s}
                    data-testid={`inbox-filter-${s}`}
                    onClick={() => setStatus(s)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold uppercase tracking-wider transition-colors ${
                      status === s
                        ? "bg-[#D4AF37] font-bold text-[#08111E]"
                        : "text-[#9BAAC2] hover:text-[#F2F5FA]"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        }
      />

      {/* Scope banner: private club comms are always scoped to exactly one club */}
      <div
        data-testid="inbox-scope-banner"
        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] px-4 py-2.5 text-xs text-[#9BAAC2]"
      >
        <span>
          {effectiveClubId
            ? `Scope: ${clubs.find((c: any) => c.club_id === effectiveClubId)?.club_name || "Selected club"} — private to this club's owner.`
            : "Scope: All My Clubs — the Inbox and decisions below span every club you own. Pick a single club for staff, squad, meetings and announcements."}
        </span>
        {effectiveClubId && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B7E9B] absolute left-2.5 top-2" />
              <input
                type="search"
                value={commsSearch}
                onChange={(e) => setCommsSearch(e.target.value)}
                placeholder="Search club messages..."
                aria-label="Search club communications"
                className="rounded-[10px] border border-[#1E3250] bg-[#050B14] py-1 pl-8 pr-3 text-xs text-[#F2F5FA] placeholder:text-[#6B7E9B] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#9BAAC2] cursor-pointer">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
              />
              Show archived threads
            </label>
          </div>
        )}
      </div>
      {effectiveClubId && commsSearch.trim() && (
        <div data-testid="comms-search-results" className="rounded-xl border border-emerald-500/30 bg-slate-900/90 p-3 space-y-2">
          <div className="text-xs font-bold text-emerald-300">
            Search matches for &ldquo;{commsSearch.trim()}&rdquo; ({searchResults.length})
          </div>
          {searchResults.length === 0 ? (
            <p className="text-xs text-slate-400">No club messages matched that query.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {searchResults.slice(0, 6).map((m: any) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    if (m.conversation_id) {
                      setActiveThreadId(m.conversation_id);
                      setDestination("direct");
                    }
                  }}
                  className="rounded-lg border border-white/10 bg-slate-950 p-2 text-left text-xs hover:border-emerald-400"
                >
                  <div className="font-bold text-white truncate">
                    {m.sender_name} · {m.sender_role}
                  </div>
                  <div className="text-slate-300 line-clamp-2 mt-0.5">{m.body}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {needsClub && (
        <div data-testid="inbox-pick-club" className="rounded-2xl border border-amber-500/30 bg-slate-900 p-5 space-y-3">
          <p className="text-sm font-bold text-white">Choose a club to open its private communications</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(summary?.clubs || clubs.map((c: any) => ({ club_id: c.club_id, club_name: c.club_name }))).map((c: any) => (
              <button
                key={c.club_id}
                type="button"
                onClick={() => setSelectedClubId(c.club_id)}
                className="rounded-xl border border-white/10 bg-slate-950 p-3 text-left hover:border-emerald-400"
              >
                <span className="block text-sm font-bold text-white">{c.club_name}</span>
                <span className="text-xs text-slate-400">
                  {c.unread_inbox ?? 0} unread inbox · {c.unread_comms ?? 0} unread messages · {c.pending_decisions ?? 0} decisions
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 8-Destination Club Communications Navigation Bar */}
      <div className="flex flex-wrap gap-1.5 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-2">
        {DESTINATIONS.map((d) => {
          const Icon = d.icon;
          const isCurrent = destinationState === d.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setDestination(d.id);
                if (d.id === "archive") {
                  setSelectedCategory("archive");
                } else if (selectedCategory === "archive") {
                  setSelectedCategory("all");
                }
              }}
              className={`flex items-center gap-2 rounded-[10px] border px-3.5 py-2 text-xs font-bold transition-colors ${
                isCurrent
                  ? "border-[#D4AF37] bg-[#D4AF37] text-[#08111E]"
                  : "border-[#1E3250] bg-[#0F1C30] text-[#9BAAC2] hover:border-[#2E4A73] hover:text-[#F2F5FA]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{d.label}</span>
              {Boolean(d.badge && d.badge > 0) && (
                <span
                  className={`gx-mono rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                    isCurrent ? "bg-[#08111E] text-[#E8C766]" : "bg-[#D4AF37]/15 text-[#E8C766]"
                  }`}
                >
                  {d.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* DESTINATION 1 & 8: INBOX & ARCHIVE */}
      {(destination === "inbox" || destination === "archive") && (
        <>
          <div className="flex items-center space-x-1 border-b border-slate-800 pb-2 overflow-x-auto no-scrollbar">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = selectedCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  onClick={() => {
                    setSelectedCategory(cat.key);
                    if (cat.key === "archive") setDestination("archive");
                    else setDestination("inbox");
                  }}
                  className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? "bg-slate-800 text-amber-400 font-bold border border-amber-500/30"
                      : "text-slate-400 hover:text-white hover:bg-slate-900 border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{cat.label}</span>
                  {cat.key === "deadlines" && counts.deadlines > 0 && (
                    <span className="bg-red-500/20 text-red-400 text-[10px] px-1.5 rounded-full font-mono">
                      {counts.deadlines}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {isLoading ? (
            <Loading />
          ) : error ? (
            <div
              data-testid="inbox-error-state"
              className="p-6 rounded-xl bg-red-950/20 border border-red-500/30 text-red-300"
            >
              <p className="font-semibold">Unable to load owner inbox</p>
              <p className="text-xs text-red-400 mt-1">
                {(error as any)?.message || "Failed to reach GTEX owner services."}
              </p>
              <button
                onClick={() => refetch()}
                className="mt-3 px-3 py-1 bg-red-900/40 hover:bg-red-900/60 border border-red-700/50 rounded text-xs text-white"
              >
                Retry
              </button>
            </div>
          ) : items.length === 0 ? (
            <Empty
              title="No Messages"
              body={
                isArchiveCategory
                  ? "No archived messages found."
                  : "Advance the world day from the Control Center or review active matches to generate new correspondence."
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {items.map((i: any) => (
                <InboxItem key={i.id} item={i} />
              ))}
            </div>
          )}
        </>
      )}

      {/* DESTINATION 2: DIRECT CONVERSATIONS (Owner/Manager ↔ Staff & Squad Players) */}
      {destination === "direct" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Directory of Staff & Players */}
          <div className="lg:col-span-4 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-4 space-y-4 max-h-[640px] overflow-y-auto">
            <div>
              <input
                type="search"
                value={peopleFilter}
                onChange={(e) => setPeopleFilter(e.target.value)}
                placeholder="Filter staff or squad..."
                aria-label="Filter club contacts"
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-1.5 text-xs text-white mb-3"
              />
              <div className="text-[11px] font-black uppercase tracking-wider text-emerald-400 mb-2">
                Executive & Coaching Staff
              </div>
              <div className="space-y-1.5">
                {filteredStaffContacts.map((sc) => {
                  const matchedThread = directThreads.find(
                    (t) => t.thread_id === sc.thread_id || t.thread_key === sc.contact_id
                  );
                  const unread = Number(matchedThread?.unread_count || 0);
                  const isSel =
                    activeThreadId === sc.contact_id ||
                    (sc.thread_id && activeThreadId === sc.thread_id) ||
                    currentThread?.thread_key === sc.contact_id;
                  return (
                    <button
                      key={sc.contact_id}
                      type="button"
                      onClick={() => setActiveThreadId(sc.thread_id || sc.contact_id)}
                      className={`w-full p-2.5 rounded-xl border text-left flex items-center gap-3 transition ${
                        isSel
                          ? "border-emerald-400 bg-emerald-500/15"
                          : "border-white/5 bg-slate-950/70 hover:border-white/20"
                      }`}
                    >
                      <img
                        src={sc.portrait_url}
                        alt={sc.name}
                        className="w-10 h-10 rounded-full object-cover border border-white/15 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{sc.name}</div>
                        <div className="text-[11px] text-slate-400 truncate">{sc.title}</div>
                      </div>
                      {unread > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                          {unread}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-emerald-300">{sc.mood}%</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-black uppercase tracking-wider text-amber-400 mb-2">
                Squad Players & Academy Regens ({filteredPlayerContacts.length})
              </div>
              <div className="space-y-1.5">
                {filteredPlayerContacts.map((pc) => {
                  const matchedThread = directThreads.find(
                    (t) => t.thread_id === pc.thread_id || t.thread_key === pc.contact_id
                  );
                  const isSel =
                    activeThreadId === pc.contact_id ||
                    (pc.thread_id && activeThreadId === pc.thread_id) ||
                    currentThread?.thread_key === pc.contact_id;
                  return (
                    <button
                      key={pc.contact_id}
                      type="button"
                      onClick={() => setActiveThreadId(pc.thread_id || pc.contact_id)}
                      className={`w-full p-2.5 rounded-xl border text-left flex items-center gap-3 transition ${
                        isSel
                          ? "border-amber-400 bg-amber-500/15"
                          : "border-white/5 bg-slate-950/70 hover:border-white/20"
                      }`}
                    >
                      <img
                        src={pc.portrait_url}
                        alt={pc.name}
                        className="w-10 h-10 rounded-full object-cover border border-white/15 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">
                          {pc.name} {pc.is_regen ? "· ✨ Regen" : ""}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {pc.position} · OVR {pc.rating} · Morale {pc.morale}%
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Active Conversation Thread */}
          <div className="lg:col-span-8 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] flex flex-col min-h-[640px]">
            <div className="p-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {currentThread?.portrait_url && (
                  <img
                    src={currentThread.portrait_url}
                    alt=""
                    className="w-11 h-11 rounded-full object-cover border border-emerald-400/40"
                  />
                )}
                <div>
                  <div className="text-sm font-black text-white">
                    {currentThread?.participant_name || activeThreadId.replace("staff:", "").replace(/_/g, " ")}
                  </div>
                  <div className="text-xs text-slate-400">
                    {currentThread?.participant_role || "Direct Club Communication Line"}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="verified-sender">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleTriggerProactiveSync}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 font-bold hover:bg-emerald-500/20"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Sync Proactive Staff
                </button>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${commsLive ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-white/10 text-slate-400"}`}>
                  <Wifi className="w-3 h-3" /> {commsLive ? "Live" : "Synced"}
                </span>
                {currentThread?.thread_id && (currentThread?.unread_count || 0) > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkThreadRead}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/15 bg-slate-950 text-slate-200 hover:border-emerald-400"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-emerald-400" /> Mark read
                  </button>
                )}
                {currentThread?.thread_id && (
                  <button
                    type="button"
                    onClick={handleArchiveThread}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/15 bg-slate-950 text-slate-200 hover:border-amber-400"
                  >
                    <Archive className="w-3.5 h-3.5 text-amber-400" /> {currentThread.archived_at ? "Restore" : "Archive"}
                  </button>
                )}
                <span className="px-2.5 py-1 rounded-lg font-bold bg-amber-400 text-slate-950">
                  {commsData?.owner_authority?.verified_name || "Club Owner"} · Club Owner (verified)
                </span>
              </div>
            </div>

            {/* Autonomous Staff Persistent Personality & 9-Dimension Relationship Telemetry */}
            {activeStaffContact?.personality_profile && activeStaffContact?.relationship_health && (
              <div
                data-testid="staff-personality-relationship-banner"
                className="px-4 py-3 bg-slate-950/90 border-b border-white/10 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-black">
                      {activeStaffContact.personality_profile.archetype_label ||
                        activeStaffContact.personality_profile.preferred_tactical_philosophy ||
                        activeStaffContact.personality_profile.recruitment_philosophy ||
                        activeStaffContact.personality_profile.specialist_focus ||
                        "Autonomous Professional"}
                    </span>
                    {activeStaffContact.personality_profile.preferred_formations && (
                      <span className="px-2 py-0.5 rounded bg-slate-900 border border-white/10 text-slate-300">
                        Formations: {(activeStaffContact.personality_profile.preferred_formations || []).join(" / ")}
                      </span>
                    )}
                    {typeof activeStaffContact.personality_profile.youth_development_commitment === "number" && (
                      <span className="px-2 py-0.5 rounded bg-slate-900 border border-white/10 text-slate-300">
                        Youth Commitment: {activeStaffContact.personality_profile.youth_development_commitment}
                      </span>
                    )}
                    {typeof activeStaffContact.personality_profile.professional_independence === "number" && (
                      <span className="px-2 py-0.5 rounded bg-slate-900 border border-white/10 text-slate-300">
                        Independence: {activeStaffContact.personality_profile.professional_independence}
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-black uppercase text-[10px] ${
                      activeStaffContact.relationship_health.ultimatum_active ||
                      activeStaffContact.relationship_health.resignation_notice_served
                        ? "bg-red-500/20 text-red-300 border border-red-500/40"
                        : activeStaffContact.relationship_health.tension >= 50
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                        : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    }`}
                  >
                    Relationship: {activeStaffContact.relationship_health.status || "aligned"}
                  </span>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5 text-[10px]">
                  {[
                    ["Trust", activeStaffContact.relationship_health.trust],
                    ["Respect", activeStaffContact.relationship_health.respect],
                    ["Alignment", activeStaffContact.relationship_health.alignment],
                    ["Tension", activeStaffContact.relationship_health.tension],
                    ["Loyalty", activeStaffContact.relationship_health.loyalty],
                    ["Ambition", activeStaffContact.relationship_health.ambition_compatibility],
                    ["Autonomy", activeStaffContact.relationship_health.autonomy],
                    ["Confidence", activeStaffContact.relationship_health.confidence],
                    ["Culture", activeStaffContact.relationship_health.culture_alignment],
                  ].map(([label, val]) => (
                    <div
                      key={String(label)}
                      className="rounded-lg bg-slate-900/90 border border-white/5 px-2 py-1 text-center"
                    >
                      <div className="text-slate-400 truncate">{label}</div>
                      <div className="font-black text-white">{val == null || val === "" ? "—" : val}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[420px]">
              {currentHasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={handleLoadOlderThreadMessages}
                    className="px-3 py-1 rounded-lg border border-white/15 bg-slate-950 text-xs text-slate-300 hover:border-emerald-400 disabled:opacity-50"
                  >
                    {loadingOlder ? "Loading..." : "Load older messages"}
                  </button>
                </div>
              )}
              {currentThreadMessages.length === 0 ? (
                <div className="text-center text-xs text-slate-400 py-12">
                  Start a direct conversation below. All messages persist to the club communication log and generate
                  grounded replies based on real club state.
                </div>
              ) : (
                currentThreadMessages.map((m: any) => {
                  const isMe = m.sender_type === "owner" || m.sender_type === "manager";
                  const decisionOutcome = m.action_payload?.decision_outcome;
                  const recCandidate = m.action_payload?.state_effects?.recommended_candidate;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}
                    >
                      <div className="text-[10px] text-slate-400 mb-1 px-1 flex items-center gap-2">
                        <span>
                          {m.sender_name} · {m.sender_role} · Day {m.world_day || 1}
                        </span>
                        {!isMe && decisionOutcome && (
                          <span
                            data-testid="layer-a-decision-badge"
                            className={`px-1.5 py-0.5 rounded font-black uppercase text-[9px] border ${
                              decisionOutcome === "accepted"
                                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                : decisionOutcome === "declined" ||
                                  decisionOutcome === "formal_disagreement" ||
                                  decisionOutcome === "ultimatum" ||
                                  decisionOutcome === "resignation_notice"
                                ? "bg-red-500/20 text-red-300 border-red-500/40"
                                : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                            }`}
                          >
                            Decision: {String(decisionOutcome).replace(/_/g, " ")}
                          </span>
                        )}
                      </div>
                      <div
                        className={`max-w-xl rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                          isMe
                            ? "bg-emerald-500 text-slate-950 font-semibold"
                            : "bg-slate-950 border border-white/10 text-slate-200"
                        }`}
                      >
                        {m.body}
                        {!isMe && recCandidate && (
                          <div className="mt-2.5 p-2.5 rounded-xl bg-slate-900 border border-emerald-500/30 space-y-1 text-[11px]">
                            <div className="font-black text-emerald-300">
                              Shortlisted Target: {recCandidate.player_name} ({recCandidate.position} · Age{" "}
                              {recCandidate.age} · GSI {recCandidate.gsi})
                            </div>
                            <div className="text-slate-300">
                              Est. Fee: {Number(recCandidate.estimated_fee || 0).toLocaleString()} GTX · Weekly Wage:{" "}
                              {Number(recCandidate.weekly_wage || 0).toLocaleString()} GTX
                            </div>
                          </div>
                        )}
                        {!isMe && m.action_payload?.label && (
                          <div className="mt-2 pt-2 border-t border-white/10">
                            <button
                              type="button"
                              onClick={() => handleThreadActionPayload(m.action_payload)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold text-[11px] hover:bg-emerald-500/30"
                            >
                              {m.action_payload.label}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 pt-2 border-t border-white/10 flex flex-wrap gap-1.5">
              {[
                "I want to see our 16-year-old academy striker in the next match.",
                "I think we are becoming too defensive. I want the club to play more attacking football.",
                "I want us to sign a left winger with a GSI between 80 and 85.",
                "I want our academy players to receive more first-team opportunities.",
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setDraftMessage(suggestion)}
                  className="px-2.5 py-1 rounded-lg bg-slate-950 border border-white/10 text-[10px] text-slate-300 hover:border-emerald-400 hover:text-white transition"
                >
                  {suggestion.slice(0, 48)}…
                </button>
              ))}
            </div>

            <form onSubmit={handleSendDirectMessage} className="p-4 flex gap-2">
              <input
                type="text"
                value={draftMessage}
                onChange={(e) => setDraftMessage(e.target.value)}
                placeholder="Ask about tactics, transfer budget, academy readiness, contract morale, or training..."
                className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={busyAction || !draftMessage.trim()}
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-black flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </form>
          </div>
        </div>
      )}

      {/* DESTINATION 3 & 4: STAFF ROOM & SQUAD ROOM */}
      {(destination === "staff_room" || destination === "squad_room") && (
        <div className="rounded-2xl border border-white/10 bg-slate-900/90 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-white">
                {destination === "staff_room"
                  ? "Executive & Coaching Staff Room"
                  : "First-Team & Academy Squad Dressing Room"}
              </h2>
              <p className="text-xs text-slate-400">
                {destination === "staff_room"
                  ? "Cross-departmental alignment between the Owner, General Manager, First-Team Manager, HOYD, Chief Scout, and Medical Director."
                  : "Live dressing-room pulse, captain updates, and direct leadership addresses."}
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={roomDraft}
              onChange={(e) => setRoomDraft(e.target.value)}
              placeholder={
                destination === "staff_room"
                  ? "Post a strategic directive to all department heads..."
                  : "Address the squad before the next competitive fixture..."
              }
              className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-4 py-2.5 text-xs text-white"
            />
            <button
              type="button"
              disabled={busyAction || !roomDraft.trim()}
              onClick={() =>
                handleSendRoomMessage(destination === "staff_room" ? "room:staff" : "room:squad")
              }
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-black"
            >
              Post to Room
            </button>
          </div>

          <div className="space-y-3">
            {(destination === "staff_room" ? staffRoomFeed : squadRoomFeed).map((entry: any) => (
              <div key={entry.id} className="p-4 rounded-xl bg-slate-950 border border-white/10 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-400">
                    {entry.sender_name} · {entry.sender_role}
                  </span>
                  <span className="text-slate-500">
                    {entry.department || entry.tag} · World Day {entry.world_day || 1}
                  </span>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">{entry.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* DESTINATION 5: MEETINGS (Meaningful Boardroom Negotiation System) */}
      {destination === "meetings" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleConveneMeeting}
            className="lg:col-span-5 rounded-2xl border border-white/10 bg-slate-900 p-5 space-y-4 h-fit"
          >
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-amber-400" /> Convene Club Meeting
            </h3>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Meeting Subject</label>
              <input
                type="text"
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                placeholder="e.g., Q2 Transfer Budget & Academy Pathway Alignment"
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Summit Type</label>
              <select
                value={meetingType}
                onChange={(e) => setMeetingType(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
              >
                <option value="boardroom">Boardroom Executive Alignment</option>
                <option value="manager_performance_review">Manager Performance Review</option>
                <option value="playing_philosophy_discussion">Playing Philosophy Discussion</option>
                <option value="academy_development_strategy">Academy Development Strategy</option>
                <option value="recruitment_budget_meeting">Recruitment Budget Meeting</option>
                <option value="transfer_target_review">Transfer Target Review</option>
                <option value="manager_owner_disagreement">Manager–Owner Disagreement Summit</option>
                <option value="squad_depth_discussion">Squad Depth Discussion</option>
                <option value="contract_and_wage_review">Contract & Wage Structure Review</option>
                <option value="club_culture_discussion">Long-Term Club Culture Discussion</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Agenda & Action Mandates</label>
              <textarea
                rows={3}
                value={meetingAgenda}
                onChange={(e) => setMeetingAgenda(e.target.value)}
                placeholder="Outline key decisions, philosophy tensions, or recruitment targets..."
                className="w-full rounded-xl bg-slate-950 border border-white/15 p-3 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction || !meetingTitle.trim()}
              className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-xs font-black"
            >
              Convene Meeting Now
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            {meetingsList.map((m: any) => {
              const meetingKey = m.id || m.meeting_id;
              return (
                <div key={meetingKey} className="p-5 rounded-2xl bg-slate-900 border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-amber-400">
                      {String(m.meeting_type || "boardroom").replace(/_/g, " ")}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px] font-bold">
                      {m.status} · Day {m.world_day || m.scheduled_world_day || 1}
                    </span>
                  </div>
                  <div className="text-base font-bold text-white">{m.title}</div>
                  {m.agenda && <p className="text-xs text-slate-300">{m.agenda}</p>}

                  {/* Individual Staff Contributions */}
                  {Array.isArray(m.contributions) && m.contributions.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                        Boardroom Participant Statements
                      </div>
                      {m.contributions.map((c: any, idx: number) => (
                        <div key={idx} className="p-3 rounded-xl bg-slate-950 border border-white/10 space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-emerald-300">
                              {c.speaker_name} · {c.speaker_title}
                            </span>
                            {c.stance && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 text-[10px]">
                                {c.stance}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed">{c.statement}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Inter-Staff Disagreements */}
                  {Array.isArray(m.disagreements) && m.disagreements.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                        Active Inter-Staff Tensions
                      </div>
                      {m.disagreements.map((d: any, idx: number) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1"
                        >
                          <div className="font-black text-amber-300">
                            {d.axis} · Severity: {d.severity}
                          </div>
                          <div>{d.summary}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Interactive Boardroom Resolutions */}
                  {Array.isArray(m.proposed_resolutions) &&
                    m.proposed_resolutions.length > 0 &&
                    m.status !== "completed" && (
                      <div className="space-y-2 pt-2">
                        <div className="text-[11px] font-black uppercase tracking-wider text-emerald-400">
                          Ratify Executive Resolution
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          {m.proposed_resolutions.map((resOpt: any) => (
                            <div
                              key={resOpt.resolution_id}
                              className="p-3 rounded-xl bg-slate-950 border border-white/10 flex flex-col justify-between gap-2"
                            >
                              <div>
                                <div className="text-xs font-bold text-white">{resOpt.label}</div>
                                <p className="text-[11px] text-slate-400 mt-1">{resOpt.summary}</p>
                              </div>
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleResolveMeeting(meetingKey, resOpt.resolution_id)}
                                className="w-full py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-[11px] font-black"
                              >
                                Ratify Option
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {m.outcome_summary && (
                    <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300">
                      {m.outcome_summary}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DESTINATION 6: REQUESTS & DECISIONS */}
      {destination === "decisions" && (
        <div className="space-y-6">
          {/* Long-Term Club Culture & Identity */}
          {clubCulture && (
            <div className="rounded-2xl border border-emerald-500/30 bg-slate-900 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400">
                    Long-Term Club Culture & Identity
                  </span>
                  <h3 className="text-base font-black text-white mt-0.5">
                    Primary Identity:{" "}
                    {clubCulture.primary_identity
                      ? String(clubCulture.primary_identity).replace(/_/g, " ")
                      : "Not filed"}
                    {clubCulture.target_identity
                      ? ` → Transitioning to ${String(clubCulture.target_identity).replace(/_/g, " ")}${
                          clubCulture.transition_progress_pct == null
                            ? ""
                            : ` (${clubCulture.transition_progress_pct}%)`
                        }`
                      : ""}
                  </h3>
                </div>
              </div>
              {clubCulture.dimensions && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {Object.entries(clubCulture.dimensions).map(([dimKey, dimVal]: [string, any]) => (
                    <div key={dimKey} className="p-2.5 rounded-xl bg-slate-950 border border-white/10">
                      <div className="text-[11px] text-slate-400 capitalize">{dimKey.replace(/_/g, " ")}</div>
                      <div className="text-sm font-black text-white mt-0.5">{dimVal}/100</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* GM & Chief Scout Recruitment Assignments */}
          {recruitmentAssignments.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-slate-900 p-5 space-y-3">
              <div className="text-xs font-black uppercase tracking-wider text-amber-400">
                Active GM & Chief Scout Recruitment Shortlists ({recruitmentAssignments.length})
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {recruitmentAssignments.map((ra: any) => (
                  <div key={ra.id} className="p-4 rounded-xl bg-slate-950 border border-white/10 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-white">
                        Target: {ra.target_position} (GSI {ra.min_gsi}–{ra.max_gsi})
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                        {ra.gm_evaluation_status}
                      </span>
                    </div>
                    {ra.recommended_candidate && (
                      <div className="text-emerald-300 font-semibold">
                        Lead Candidate: {ra.recommended_candidate.player_name} · Age {ra.recommended_candidate.age} ·
                        GSI {ra.recommended_candidate.gsi} ({Number(ra.recommended_candidate.estimated_fee || 0).toLocaleString()} GTX)
                      </div>
                    )}
                    {ra.gm_notes && <p className="text-slate-400">{ra.gm_notes}</p>}
                    <div className="pt-2 flex items-center justify-between gap-2 border-t border-white/5">
                      <span className="text-[10px] text-slate-500 uppercase font-bold">
                        Status: {String(ra.status || "open").replace(/_/g, " ")}
                      </span>
                      {ra.status === "completed" ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black">
                          Signed &amp; Recorded
                        </span>
                      ) : ra.status !== "rejected_by_owner" ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={async () => {
                            if (!effectiveClubId) return;
                            setBusyAction(true);
                            try {
                              const resExec = await api.post(
                                `/owner/clubs/${effectiveClubId}/recruitment/${ra.id}/execute`,
                                {}
                              );
                              if (resExec.data?.executed) {
                                toast.success(
                                  `Signed ${resExec.data.player_name} (${Number(resExec.data.fee_gtex || 0).toLocaleString()} GTX)`
                                );
                              } else {
                                toast.error(
                                  `Signing halted: ${resExec.data?.reason || "unable to execute"}`
                                );
                              }
                              refetchComms();
                              refresh();
                            } catch (err: any) {
                              toast.error(err?.response?.data?.detail?.detail || "Signing execution failed");
                            } finally {
                              setBusyAction(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-[10px] font-black"
                        >
                          Execute Authorised Signing
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {dilemma && (
            <div className="rounded-2xl border border-amber-400/40 bg-slate-900 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-amber-400">
                  Executive Boardroom Dilemma · Status: {dilemma.status}
                </span>
              </div>
              <h3 className="text-xl font-black text-white">{dilemma.title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{dilemma.description || dilemma.context}</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(dilemma.choices || []).map((ch: any) => (
                  <div
                    key={ch.choice_id}
                    className="p-4 rounded-xl bg-slate-950 border border-white/10 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-bold text-white">{ch.label}</div>
                      <p className="text-xs text-slate-400 mt-1">{ch.description || ch.impact}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction || dilemma.status === "resolved"}
                      onClick={() => handleResolveDilemma(ch.choice_id)}
                      className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-black"
                    >
                      {dilemma.selected_choice_id === ch.choice_id ? "Ratified Choice" : "Approve Option"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {items
              .filter((i: any) => i.is_decision)
              .map((i: any) => (
                <InboxItem key={i.id} item={i} />
              ))}
          </div>
        </div>
      )}

      {/* DESTINATION 7: ANNOUNCEMENTS */}
      {destination === "announcements" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handlePublishAnnouncement}
            className="lg:col-span-5 rounded-2xl border border-white/10 bg-slate-900 p-5 space-y-4"
          >
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-emerald-400" /> Issue Official Club Communiqué
            </h3>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Headline</label>
              <input
                type="text"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Official Club Statement..."
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Target Audience</label>
              <select
                value={annAudience}
                onChange={(e) => setAnnAudience(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs text-white"
              >
                <option value="all_club">All Club (Board, Staff, Squad & Supporters)</option>
                <option value="squad_only">Internal Dressing Room Only</option>
                <option value="staff_only">Internal Executive Staff Only</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Communiqué Body</label>
              <textarea
                rows={4}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Write the official club announcement..."
                className="w-full rounded-xl bg-slate-950 border border-white/15 p-3 text-xs text-white"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={annToNewsroom}
                onChange={(e) => setAnnToNewsroom(e.target.checked)}
              />
              Also syndicate as a verified public dispatch in the GTEX Newsroom
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={annToCommunity}
                onChange={(e) => setAnnToCommunity(e.target.checked)}
              />
              Also share public club announcement in GTEX Community
            </label>
            <button
              type="submit"
              disabled={busyAction || !annTitle.trim() || !annBody.trim()}
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-black"
            >
              Publish Official Communiqué
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {announcementsList.map((a: any) => (
              <div key={a.announcement_id} className="p-4 rounded-2xl bg-slate-900 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-400">{a.author}</span>
                  <span className="text-slate-400">
                    Audience: {a.audience} · Day {a.world_day}
                  </span>
                </div>
                <div className="text-base font-bold text-white">{a.title}</div>
                <p className="text-xs text-slate-300 leading-relaxed">{a.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
