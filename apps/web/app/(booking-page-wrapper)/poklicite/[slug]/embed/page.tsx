// Flowko U27: the embed variant of the call page, the redirect target of an embedded worker page
// (withEmbedSsrAppDir appends /embed). The framing exemption for it is in next.config.ts. Flowko U41: it stays the
// call page for every business, because the booking page is not shown inside other websites.
export { callPageMetadata as generateMetadata, default } from "~/flowko-call/call-page";
