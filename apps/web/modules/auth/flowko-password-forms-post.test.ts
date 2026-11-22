import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Flowko U31: every form that takes a password declares method="post". Before the page's script has loaded, a
// submit is handled by the browser itself; without a method that is a GET, which puts the form's fields in the
// address. With POST they stay in the request body. The accept page (U29d) already does this.

const webRoot = join(__dirname, "../..");

const FILES = [
  "modules/auth/login-view.tsx",
  "modules/auth/forgot-password/[id]/forgot-password-single-view.tsx",
  "modules/signup-view.tsx",
  "modules/settings/security/password-view.tsx",
  "components/setup/AdminUser.tsx",
  "modules/flowko-invite/accept-view.tsx",
];

/** The opening tags of <form …> and <Form …> in a TSX source, read up to the first ">" outside braces and strings. */
export function formOpeningTags(source: string): string[] {
  const tags: string[] = [];
  const start = /<(form|Form)(?=[\s>])/g;
  let match: RegExpExecArray | null;
  while ((match = start.exec(source))) {
    let depth = 0;
    let quote: string | null = null;
    let i = match.index + match[0].length;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    tags.push(source.slice(match.index, i + 1));
  }
  return tags;
}

describe("Flowko U31: password forms submit by POST", () => {
  it("the tag reader stops at the end of the opening tag, not at an arrow inside a prop", () => {
    const tags = formOpeningTags('<Form a={(x) => x > 1} b="c>d">\n<input /></Form>\n<form>\n</form>');
    expect(tags).toEqual(['<Form a={(x) => x > 1} b="c>d">', "<form>"]);
  });

  it.each(FILES)('%s: every form declares method="post"', (file) => {
    const tags = formOpeningTags(readFileSync(join(webRoot, file), "utf8"));
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toMatch(/\smethod="post"[\s>]/);
  });
});
