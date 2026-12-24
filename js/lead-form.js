/* CyberKids sign-up form helpers. A plain browser script: it defines window.CKLeadForm. */
(function () {
  "use strict";

  /* Shown to parents when the form cannot send their application. */
  const FALLBACK_PHONE = "+998 95 868 72 02";
  const UTM_KEY = "ck_utm";
  const UTM_FIELDS = ["source", "medium", "campaign", "content"];

  const toUtm = (read) => {
    const utm = {};
    UTM_FIELDS.forEach((field) => {
      const value = read(field);
      utm[field] = typeof value === "string" ? value : "";
    });
    return utm;
  };

  /* Storage can be blocked or hold anything; neither may break the form. */
  function readStored(storage) {
    try {
      const stored = JSON.parse(storage.getItem(UTM_KEY));
      return toUtm((field) => stored && stored[field]);
    } catch {
      return toUtm(() => "");
    }
  }

  /* The utm values of a tagged landing url, else those kept from earlier in this visit. */
  function captureUtm(search, storage) {
    const params = new URLSearchParams(search);
    if (!UTM_FIELDS.some((field) => params.get("utm_" + field))) return readStored(storage);

    const utm = toUtm((field) => params.get("utm_" + field));
    try {
      storage.setItem(UTM_KEY, JSON.stringify(utm));
    } catch {
      /* The values still go with a form sent from this page view. */
    }
    return utm;
  }

  /* The body of POST /api/lead. The server validates and normalizes every field. */
  function buildPayload(form, ctx) {
    const value = (name) => {
      const field = form.elements.namedItem(name);
      return field ? field.value : "";
    };
    return {
      childName: value("childName"),
      phone: value("phone"),
      course: value("course"),
      source: value("source"),
      /* The honeypot. Its input has a meaningless name, so that autofill leaves it empty. */
      website: value("ck_hp_x"),
      elapsedMs: ctx.now - ctx.startedAt,
      utm: ctx.utm,
      referrer: ctx.referrer,
      lang: ctx.lang,
    };
  }

  window.CKLeadForm = { captureUtm, buildPayload, FALLBACK_PHONE };
})();
