import assert from "node:assert/strict";
import {
  commercialIntent,
  isPresentationEmail,
  recommendRelationshipFollowUp,
  relationshipFollowUpPromptBlock,
  type HistoryEmail,
  type RelationshipHistory,
} from "./relationshipFollowUp.ts";
import {
  packSentEmailNotes,
  publicActivityNotes,
  readSentEmailNotes,
  sentEmailBody,
  sentEmailCreationKey,
  sentEmailStatusLabel,
  validateEmailResponse,
} from "./sentEmail.ts";

const now = new Date("2026-11-30T16:00:00.000Z");
const maria = "11111111-1111-4111-8111-111111111111";
const pedro = "22222222-2222-4222-8222-222222222222";
const companyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function email(overrides: Partial<HistoryEmail> & Pick<HistoryEmail, "id" | "sentAt" | "body">): HistoryEmail {
  return {
    contactId: maria,
    contactName: "Maria Alvarez",
    subject: "Following up",
    outreachType: "Relationship Follow-up",
    responseKind: null,
    responseText: null,
    responseAt: null,
    ...overrides,
  };
}

function history(overrides: Partial<RelationshipHistory> = {}): RelationshipHistory {
  return {
    companyNotes: null,
    contactNotes: [],
    emails: [],
    activities: [],
    commitments: [],
    ...overrides,
  };
}

function recommend(overrides: Partial<RelationshipHistory>, contactId: string | null = maria) {
  return recommendRelationshipFollowUp({
    history: history(overrides),
    selectedContactId: contactId,
    selectedContactName: contactId === maria ? "Maria Alvarez" : contactId === pedro ? "Pedro Diaz" : null,
    now,
  });
}

const quoteA = email({
  id: "email-a",
  sentAt: "2026-11-01T15:00:00.000Z",
  subject: "Lanes to quote",
  body: "Hi Maria,\n\nAny lanes I can quote?\n\nCamilo",
});
const quoteB = email({
  id: "email-b",
  sentAt: "2026-11-20T15:00:00.000Z",
  subject: "Freight to price",
  body: "Hi Maria,\n\nAnything you'd like me to price?\n\nCamilo",
});

assert.equal(commercialIntent(quoteA), "invite-lanes-to-quote");
assert.equal(commercialIntent(quoteB), commercialIntent(quoteA));

const repeated = recommend({ emails: [quoteA, quoteB] });
assert.equal(repeated.action, "call");
assert.match(repeated.reason, /no recorded reply/i);
assert.match(repeated.callObjective ?? "", /freight to price/i);
assert.equal(repeated.waitUntil, null);

const brokerResult = recommend({
  emails: [
    quoteA,
    {
      ...quoteB,
      responseKind: "client_reply",
      responseText: "Llamé y no contestó",
      responseAt: "2026-11-21T15:00:00.000Z",
    },
  ],
});
assert.equal(brokerResult.action, "call");
assert.equal(sentEmailStatusLabel({
  responseKind: "client_reply",
  responseText: "Llamé y no contestó",
}), "Broker result recorded");
assert.match(
  validateEmailResponse({
    kind: "client_reply",
    text: "Llamé y no contestó",
    respondedAt: "2026-11-21T15:00:00.000Z",
  }) ?? "",
  /broker result/i,
);

const replied = recommend({
  emails: [
    quoteA,
    {
      ...quoteB,
      responseKind: "client_reply",
      responseText: "Please send me the insurance certificate by email.",
      responseAt: "2026-11-25T15:00:00.000Z",
    },
  ],
});
assert.equal(replied.action, "email");
assert.match(replied.reason, /insurance certificate/i);
assert.equal(replied.callObjective, null);

const otherContact = recommend({
  emails: [
    quoteA,
    quoteB,
    email({
      id: "pedro-reply",
      contactId: pedro,
      contactName: "Pedro Diaz",
      sentAt: "2026-11-18T15:00:00.000Z",
      body: "Older note",
      responseKind: "client_reply",
      responseText: "Please send me the rate sheet by email.",
      responseAt: "2026-11-28T15:00:00.000Z",
    }),
  ],
});
assert.equal(otherContact.action, "call");
assert.doesNotMatch(otherContact.reason, /Pedro|rate sheet/i);

const receptionHistory = history({
  companyNotes: "Solo obtuve el email por recepción.",
  emails: [
    email({
      id: "presentation",
      sentAt: "2026-11-01T15:00:00.000Z",
      outreachType: "Post-Presentation Call Follow-up",
      subject: "Thank you",
      body: "Thank you for the introduction.",
    }),
    email({
      id: "follow-up",
      sentAt: "2026-11-10T15:00:00.000Z",
      subject: "Checking the introduction",
      body: "I sent the presentation and wanted to follow up.",
    }),
  ],
});
assert.equal(isPresentationEmail(receptionHistory.emails[0]), true);
const receptionWait = recommendRelationshipFollowUp({
  history: receptionHistory,
  selectedContactId: maria,
  selectedContactName: "Maria Alvarez",
  now,
});
assert.equal(receptionWait.action, "wait");
assert.match(receptionWait.reason, /reception/i);
assert.match(receptionWait.reason, /December 1, 2026/);
assert.ok(receptionWait.callObjective);

const receptionDue = recommendRelationshipFollowUp({
  history: {
    ...receptionHistory,
    emails: receptionHistory.emails.map((item) =>
      item.id === "follow-up" ? { ...item, sentAt: "2026-11-01T15:00:00.000Z" } : item,
    ),
  },
  selectedContactId: maria,
  selectedContactName: "Maria Alvarez",
  now,
});
assert.equal(receptionDue.action, "call");
assert.match(receptionDue.reason, /call now/i);

const otherReception = recommend(
  {
    contactNotes: [
      {
        contactId: pedro,
        contactName: "Pedro Diaz",
        notes: "Solo obtuve el email por recepción.",
      },
    ],
    emails: receptionHistory.emails,
  },
);
assert.notEqual(otherReception.action, "wait");
assert.doesNotMatch(otherReception.reason, /reception/i);

const callDate = recommend({
  emails: [
    {
      ...quoteB,
      responseKind: "client_reply",
      responseText: "Please call me on December 15.",
      responseAt: "2026-11-25T15:00:00.000Z",
    },
  ],
});
assert.equal(callDate.action, "wait");
assert.match(callDate.reason, /December 15, 2026/);
assert.equal(callDate.waitUntil, "2026-12-15T00:00:00.000Z");

const callToday = recommend({
  commitments: [
    {
      contactId: maria,
      contactName: "Maria Alvarez",
      title: "Call Maria",
      notes: "She asked me to call her.",
      dueAt: "2026-11-30T15:00:00.000Z",
      recordedAt: "2026-11-20T15:00:00.000Z",
    },
  ],
});
assert.equal(callToday.action, "call");
assert.match(callToday.reason, /date has arrived|call now/i);

const noLanes = recommend({ emails: [] });
assert.equal(noLanes.action, "email");
assert.match(noLanes.reason, /No sent email/i);
assert.doesNotMatch(noLanes.reason, /lane from|McAllen|invented a lane/i);

const firstKey = sentEmailCreationKey({
  companyId,
  contactId: maria,
  subject: quoteB.subject,
  body: quoteB.body,
});
const sameKey = sentEmailCreationKey({
  companyId,
  contactId: maria,
  subject: `  ${quoteB.subject}  `,
  body: quoteB.body,
});
const editedKey = sentEmailCreationKey({
  companyId,
  contactId: maria,
  subject: quoteB.subject,
  body: `${quoteB.body}\nUpdated in Outlook.`,
});
const companyKey = sentEmailCreationKey({
  companyId,
  contactId: null,
  subject: quoteB.subject,
  body: quoteB.body,
});
assert.equal(firstKey, sameKey);
assert.notEqual(firstKey, editedKey);
assert.notEqual(firstKey, companyKey);
assert.ok(firstKey.startsWith("sent-email:"));
assert.ok(firstKey.length >= 8 && firstKey.length <= 160);

const versions = ["Version one", "Version two", "Version three"].map((body) =>
  sentEmailCreationKey({ companyId, contactId: maria, subject: "Hello", body }),
);
assert.equal(new Set(versions).size, 3);

assert.equal(
  sentEmailStatusLabel({ responseKind: null, responseText: null }),
  "Sent · No response recorded",
);

const prompt = relationshipFollowUpPromptBlock({
  goal: "Habla de tú y pregunta si tiene cargas nuevas.",
  language: "es",
  hasLanes: false,
  guidance: "Sent emails in scope: none.",
});
assert.match(prompt, /main instruction/);
assert.match(prompt, /tú/);
assert.match(prompt, /No lane is on file/);
assert.match(prompt, /same commercial request/);
assert.match(prompt, /Sent emails in scope: none/);

const opportunityUntouched = relationshipFollowUpPromptBlock({
  goal: null,
  language: "en",
  hasLanes: true,
  guidance: null,
});
assert.match(opportunityUntouched, /Use only lanes that are already on file/);
assert.match(opportunityUntouched, /do not invent replies/i);

const packed = packSentEmailNotes("Hello from Outlook.", {
  outreachType: "Relationship Follow-up",
  responseKind: null,
  responseText: null,
  responseAt: null,
});
const unpacked = readSentEmailNotes(packed);
assert.equal(unpacked.body, "Hello from Outlook.");
assert.equal(unpacked.meta?.outreachType, "Relationship Follow-up");
assert.equal(unpacked.meta?.responseKind, null);
assert.equal(publicActivityNotes(packed), "Hello from Outlook.");
assert.doesNotMatch(publicActivityNotes(packed) ?? "", /lm-sent-email/);

const fullDraft = [
  "Subject alternatives",
  "1. Freight I can quote",
  "2. A backup quote",
  "",
  "Email draft",
  "Hello,",
  "",
  "I can quote the next shipment.",
  "",
  "Suggested next step",
  "Call them to confirm the lane.",
].join("\n");
assert.equal(
  sentEmailBody(fullDraft),
  "Hello,\n\nI can quote the next shipment.",
);
assert.equal(sentEmailBody("Subject: Freight I can quote\n\nHello from Outlook."), "Hello from Outlook.");
assert.doesNotMatch(sentEmailBody(fullDraft), /Subject alternatives|Suggested next step|Call them/i);

const withReply = packSentEmailNotes("Hello from Outlook.", {
  outreachType: "Relationship Follow-up",
  responseKind: "client_reply",
  responseText: "Please send the insurance certificate by email.",
  responseAt: "2026-11-30T18:00:00.000Z",
});
const reply = readSentEmailNotes(withReply);
assert.equal(reply.meta?.responseKind, "client_reply");
assert.equal(reply.body, "Hello from Outlook.");
