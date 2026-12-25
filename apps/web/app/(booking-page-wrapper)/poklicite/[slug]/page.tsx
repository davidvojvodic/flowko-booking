// Flowko U27: /poklicite/<slug>, the target of every old public page that the business alone books. Flowko U41: it leads
// on to the booking page (/<slug>) when the business has one, so one place decides for all of them. Temporary: the
// page of an owner who works alone again is the call page as before.
import { hasOnlinePage } from "@lib/flowko/callPage";
import type { PageProps } from "app/_types";
import { redirect } from "next/navigation";
import CallPage, { callPageMetadata } from "~/flowko-call/call-page";

export const generateMetadata = callPageMetadata;

const Page = async (props: PageProps) => {
  const { slug } = await props.params;
  if (typeof slug === "string" && (await hasOnlinePage(slug))) redirect(`/${slug}`);
  return CallPage(props);
};

export default Page;
