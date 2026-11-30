import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingColumnError } from "@/lib/followUpIdempotency";
import {
  emptyRelationshipHistory,
  type EmailResponseKind,
  type RelationshipHistory,
} from "@/lib/relationshipFollowUp";
import { readSentEmailNotes } from "@/lib/sentEmail";

const SENT_EMAIL_FIELDS =
  "id, contact_id, activity_type, subject, notes, activity_at, confirmed_outreach_type, email_response_kind, email_response_text, email_response_at";

const LEGACY_ACTIVITY_FIELDS =
  "id, contact_id, activity_type, subject, notes, activity_at";

interface ActivityRow {
  id: string;
  contact_id: string | null;
  activity_type: string;
  subject: string | null;
  notes: string | null;
  activity_at: string;
  confirmed_outreach_type?: string | null;
  email_response_kind?: string | null;
  email_response_text?: string | null;
  email_response_at?: string | null;
}

export async function fetchRelationshipHistory(
  supabase: SupabaseClient,
  input: { companyId: string; userId: string },
): Promise<{ history: RelationshipHistory; error: string | null }> {
  const companyQuery = supabase
    .from("companies")
    .select("general_notes")
    .eq("id", input.companyId)
    .eq("user_id", input.userId)
    .maybeSingle();
  const contactsQuery = supabase
    .from("contacts")
    .select("id, first_name, last_name, notes")
    .eq("company_id", input.companyId)
    .eq("user_id", input.userId);
  const followUpsQuery = supabase
    .from("follow_ups")
    .select("contact_id, title, notes, due_at, status, created_at")
    .eq("company_id", input.companyId)
    .eq("user_id", input.userId)
    .eq("status", "pending")
    .order("due_at", { ascending: true })
    .limit(30);

  const selectedActivities = await supabase
    .from("activities")
    .select(SENT_EMAIL_FIELDS)
    .eq("company_id", input.companyId)
    .eq("user_id", input.userId)
    .order("activity_at", { ascending: false })
    .limit(60);

  let activityRows = (selectedActivities.data ?? []) as ActivityRow[];
  let activityError = selectedActivities.error;

  if (activityError && isMissingColumnError(activityError, "confirmed_outreach_type")) {
    const legacyActivities = await supabase
      .from("activities")
      .select(LEGACY_ACTIVITY_FIELDS)
      .eq("company_id", input.companyId)
      .eq("user_id", input.userId)
      .order("activity_at", { ascending: false })
      .limit(60);
    activityRows = (legacyActivities.data ?? []) as ActivityRow[];
    activityError = legacyActivities.error;
  }

  const [companyResult, contactsResult, followUpsResult] = await Promise.all([
    companyQuery,
    contactsQuery,
    followUpsQuery,
  ]);

  if (activityError) {
    return { history: emptyRelationshipHistory(), error: activityError.message };
  }
  if (companyResult.error) {
    return { history: emptyRelationshipHistory(), error: companyResult.error.message };
  }
  if (contactsResult.error) {
    return { history: emptyRelationshipHistory(), error: contactsResult.error.message };
  }
  if (followUpsResult.error) {
    return { history: emptyRelationshipHistory(), error: followUpsResult.error.message };
  }

  const contacts = (contactsResult.data ?? []) as Array<{
    id: string;
    first_name: string;
    last_name: string | null;
    notes: string | null;
  }>;
  const names = new Map(
    contacts.map((contact) => [
      contact.id,
      [contact.first_name, contact.last_name].filter(Boolean).join(" "),
    ]),
  );

  const history = emptyRelationshipHistory();
  history.companyNotes = companyResult.data?.general_notes ?? null;
  history.contactNotes = contacts
    .filter((contact) => contact.notes?.trim())
    .map((contact) => ({
      contactId: contact.id,
      contactName: names.get(contact.id) ?? contact.first_name,
      notes: contact.notes ?? "",
    }));

  for (const row of activityRows) {
    const contactName = row.contact_id ? names.get(row.contact_id) ?? null : null;
    const stored = readSentEmailNotes(row.notes);
    const outreachType = row.confirmed_outreach_type ?? stored.meta?.outreachType ?? null;
    if (row.activity_type === "email" || outreachType) {
      history.emails.push({
        id: row.id,
        contactId: row.contact_id,
        contactName,
        subject: row.subject?.trim() || "(No subject)",
        body: stored.meta ? stored.body : row.notes ?? "",
        sentAt: row.activity_at,
        outreachType,
        responseKind: responseKind(row.email_response_kind) ?? stored.meta?.responseKind ?? null,
        responseText: row.email_response_text ?? stored.meta?.responseText ?? null,
        responseAt: row.email_response_at ?? stored.meta?.responseAt ?? null,
      });
      continue;
    }
    history.activities.push({
      contactId: row.contact_id,
      contactName,
      activityType: row.activity_type,
      subject: row.subject,
      notes: row.notes,
      occurredAt: row.activity_at,
    });
  }

  history.commitments = (
    (followUpsResult.data ?? []) as Array<{
      contact_id: string | null;
      title: string;
      notes: string | null;
      due_at: string;
      created_at: string | null;
    }>
  ).map((followUp) => ({
    contactId: followUp.contact_id,
    contactName: followUp.contact_id ? names.get(followUp.contact_id) ?? null : null,
    title: followUp.title,
    notes: followUp.notes,
    dueAt: followUp.due_at,
    recordedAt: followUp.created_at,
  }));

  return { history, error: null };
}

function responseKind(value: string | null | undefined): EmailResponseKind | null {
  if (value === "client_reply" || value === "broker_result") return value;
  return null;
}
