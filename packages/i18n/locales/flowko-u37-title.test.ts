import { describe, expect, it } from "vitest";

import en from "./en/common.json";
import sl from "./sl/common.json";

// Flowko U37 (David, 2026-12-24): the app cannot decline a name or a weekday, and the date of a mail starts with the
// time („09:00 - 11:30, sreda, 13. januar 2027“). So these texts take names and dates in their basic form only.
describe("the visit's title and the mail subjects", () => {
  it("Slovene", () => {
    expect(sl.event_between_users).toBe("{{eventName}} ({{host}}, {{attendeeName}})");
    expect(sl.event_type_has_been_rescheduled_on_time_date).toBe(
      "Vaš termin {{title}} je prestavljen. Nov termin: {{date}}"
    );
    expect(sl.event_cancelled_subject).toBe("Odpovedano: {{title}}, {{date}}");
    expect(sl.event_declined_subject).toBe("Zavrnjeno: {{title}}, {{date}}");
    expect(sl.event_awaiting_approval_subject).toBe("Čaka na odobritev: {{title}}, {{date}}");
  });

  it("English stays", () => {
    expect(en.event_between_users).toBe("{{eventName}} between {{host}} and {{attendeeName}}");
    expect(en.event_type_has_been_rescheduled_on_time_date).toBe(
      "Your {{title}} has been rescheduled to {{date}}."
    );
    expect(en.event_cancelled_subject).toBe("Canceled: {{title}} at {{date}}");
    expect(en.event_declined_subject).toBe("Declined: {{title}} at {{date}}");
    expect(en.event_awaiting_approval_subject).toBe("Awaiting approval: {{title}} at {{date}}");
  });
});
