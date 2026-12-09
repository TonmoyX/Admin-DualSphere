"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Check, ExternalLink, IdCard, ShieldAlert, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Ago, FilterChips, MiniAvatar, PageHeader, Pagination, Spinner, StatusPill } from "@/components/admin/common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { del, errorMessage, get, getBlob, post } from "@/lib/api";

type Category = "creator" | "public_figure" | "business" | "organization" | "journalist" | "other";
const CATEGORY: Record<Category, string> = {
  creator: "Creator", public_figure: "Public figure", business: "Business / brand",
  organization: "Organization", journalist: "Journalist / media", other: "Other",
};
type DocSide = "passport" | "front" | "back";
const DOC_TYPE = { passport: "Passport", national_id: "National ID card" } as const;
const SIDE: Record<DocSide, string> = { passport: "Passport photo page", front: "ID card — front", back: "ID card — back" };
interface Req {
  id: string;
  fullName: string;
  category: Category;
  reason: string;
  links: string[];
  documentType: keyof typeof DOC_TYPE | null;
  documents: { id: string; side: DocSide }[];
  status: "pending" | "approved" | "rejected";
  adminNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewer: string | null;
  user: { id: string; username: string; displayName: string; avatarUrl: string | null; joinedAt: string; isVerified: boolean; emailVerified: boolean; postCount: number; followers: number };
}
type Status = "pending" | "approved" | "rejected" | "all";
const FRONTEND = process.env.NEXT_PUBLIC_FRONTEND_URL ?? "http://localhost:3000";

/**
 * Verification badge requests. Approving gives the badge; declining lets them apply again in 7 days.
 * The badge can also be given or removed directly — without any request — from a user's page (Users → Give badge).
 */
export default function VerificationPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>("pending");
  const [page, setPage] = useState(1);
  const [deciding, setDeciding] = useState<{ req: Req; decision: "approve" | "reject" } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Req | null>(null);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await del(`/admin/verification-requests/${removing.id}`);
      toast.success("Request deleted");
      qc.invalidateQueries({ queryKey: ["verification"] });
      setRemoving(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const { data, isLoading } = useQuery({
    queryKey: ["verification", status, page],
    queryFn: () => get<{ items: Req[]; total: number }>(`/admin/verification-requests?status=${status}&page=${page}&limit=20`),
    placeholderData: keepPreviousData,
  });

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      await post(`/admin/verification-requests/${deciding.req.id}`, { decision: deciding.decision, note: note.trim() || undefined });
      toast.success(deciding.decision === "approve" ? `@${deciding.req.user.username} is now verified` : "Request declined");
      qc.invalidateQueries({ queryKey: ["verification"] });
      qc.invalidateQueries({ queryKey: ["users"] });
      setDeciding(null);
      setNote("");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Verification requests" desc="People asking for the verification badge. You can also give the badge to anyone directly from Users → Give badge.">
        <FilterChips
          value={status}
          onChange={(v) => { setStatus(v); setPage(1); }}
          options={[{ v: "pending", label: "Pending" }, { v: "approved", label: "Approved" }, { v: "rejected", label: "Declined" }, { v: "all", label: "All" }]}
        />
      </PageHeader>
      {isLoading && <Spinner className="mx-auto mt-10 size-6" />}

      <div className="space-y-3">
        {data?.items.map((r) => (
          <div key={r.id} className="rounded-xl border bg-card p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <a href={`${FRONTEND}/profile/${r.user.username}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 font-medium hover:underline">
                <MiniAvatar src={r.user.avatarUrl} name={r.user.displayName} className="size-7" />
                {r.user.displayName} <span className="text-muted-foreground">@{r.user.username}</span>
              </a>
              <StatusPill status={r.status} />
              <Badge variant="outline">{CATEGORY[r.category]}</Badge>
              {r.user.isVerified && r.status === "pending" && <Badge variant="outline">Already has the badge</Badge>}
              <span className="ml-auto text-xs text-muted-foreground"><Ago date={r.createdAt} /></span>
              <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" aria-label="Delete request" title="Delete request" onClick={() => setRemoving(r)}>
                <Trash2 className="size-4" />
              </Button>
            </div>

            <div className="mb-3 grid gap-1 rounded-lg bg-muted/60 p-3 text-xs sm:grid-cols-2">
              <span><span className="text-muted-foreground">Name given: </span><span className="font-medium">{r.fullName}</span></span>
              <span><span className="text-muted-foreground">Email: </span>{r.user.emailVerified ? "verified" : "not verified"}</span>
              <span><span className="text-muted-foreground">Joined: </span>{new Date(r.user.joinedAt).toLocaleDateString()} · {r.user.postCount} posts</span>
              <span><span className="text-muted-foreground">Followers: </span>{r.user.followers}</span>
            </div>

            <p className="text-sm whitespace-pre-wrap">{r.reason}</p>
            {r.links.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {r.links.map((l) => (
                  <li key={l}>
                    <a href={l} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 break-all text-primary hover:underline">
                      <ExternalLink className="size-3.5 shrink-0" /> {l}
                    </a>
                  </li>
                ))}
              </ul>
            )}

            {r.status === "pending" && (
              <div className="mt-3 rounded-lg border p-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium">
                  <IdCard className="size-4" /> {r.documentType ? DOC_TYPE[r.documentType] : "No ID document"}
                  <span className="font-normal text-muted-foreground">· private — deleted after you decide; each view is logged</span>
                </p>
                {r.documents.length > 0 ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {r.documents.map((d) => <DocImage key={d.id} requestId={r.id} doc={d} />)}
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldAlert className="size-4" /> This request was sent before ID documents were required.</p>
                )}
              </div>
            )}

            {r.status !== "pending" && (
              <p className="mt-3 border-t pt-3 text-sm">
                <span className="text-muted-foreground">{r.status === "approved" ? "Approved" : "Declined"}{r.reviewer ? ` by @${r.reviewer}` : ""}{r.reviewedAt ? <> · <Ago date={r.reviewedAt} /></> : null}{r.adminNote ? ": " : ""}</span>
                {r.adminNote}
              </p>
            )}

            {r.status === "pending" && (
              <div className="mt-3 flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setDeciding({ req: r, decision: "reject" })}><X /> Decline</Button>
                <Button size="sm" onClick={() => setDeciding({ req: r, decision: "approve" })}><Check /> Approve & verify</Button>
              </div>
            )}
          </div>
        ))}
        {data && data.items.length === 0 && (
          <div className="rounded-xl border border-dashed py-16 text-center">
            <BadgeCheck className="mx-auto mb-2 size-8 text-muted-foreground" />
            <p className="font-medium">Nothing here</p>
            <p className="text-sm text-muted-foreground">No {status === "all" ? "" : status === "rejected" ? "declined" : status} requests.</p>
          </div>
        )}
      </div>
      {data && data.total > 20 && <div className="mt-4 rounded-xl border bg-card"><Pagination page={page} total={data.total} limit={20} onPage={setPage} /></div>}

      <Dialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this request?</DialogTitle>
            <DialogDescription>
              The request from @{removing?.user.username} and any ID photos with it are erased from the database for good — this can&apos;t be undone.
              {removing?.status === "approved" && " Their badge stays; remove it from Users if needed."}
              {removing?.status === "rejected" && " They'll be able to apply again right away."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={remove}>{busy && <Spinner />} Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deciding} onOpenChange={(o) => { if (!o) { setDeciding(null); setNote(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{deciding?.decision === "approve" ? `Verify @${deciding.req.user.username}?` : "Decline this request?"}</DialogTitle>
            <DialogDescription>
              {deciding?.decision === "approve"
                ? "The verification badge appears on their profile, posts and comments right away."
                : "No badge. They can apply again in 7 days."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="verify-note">Message to the user (optional)</Label>
            <Textarea
              id="verify-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder={deciding?.decision === "approve" ? "Welcome!" : "e.g. Please add a link to an official website or press coverage."}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeciding(null)}>Cancel</Button>
            <Button variant={deciding?.decision === "approve" ? "default" : "destructive"} disabled={busy} onClick={decide}>
              {busy && <Spinner />} {deciding?.decision === "approve" ? "Approve & verify" : "Decline"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** ID image: fetched with the admin session only when "Show" is pressed, kept in memory, never cached by the browser. */
function DocImage({ requestId, doc }: { requestId: string; doc: { id: string; side: DocSide } }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const show = async () => {
    setLoading(true);
    try {
      setUrl(URL.createObjectURL(await getBlob(`/admin/verification-requests/${requestId}/documents/${doc.id}`)));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <figure className="overflow-hidden rounded-md border bg-muted/40">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- blob: URL, not optimisable */}
          <img src={url} alt={SIDE[doc.side]} className="max-h-72 w-full object-contain bg-black/5" />
        </a>
      ) : (
        <button type="button" onClick={show} disabled={loading} className="flex h-40 w-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground hover:bg-muted">
          {loading ? <Spinner className="size-5" /> : <IdCard className="size-6" />}
          {loading ? "Opening…" : "Show document"}
        </button>
      )}
      <figcaption className="border-t px-2 py-1 text-xs text-muted-foreground">{SIDE[doc.side]}</figcaption>
    </figure>
  );
}
