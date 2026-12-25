import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ONLINE_TOKENS, onlineTheme } from "./theme";

// Flowko U41: the booking page carries its own copy of the app's colours; this keeps the two the same.
describe("the colours of the booking page (U41)", () => {
  const css = readFileSync(`${__dirname}/../../styles/flowko-theme.css`, "utf8");
  const light = css.slice(css.indexOf(":root:not(.dark)"), css.indexOf("}"));

  it.each(Object.entries(ONLINE_TOKENS).filter(([token]) => token !== "--cal-bg"))("%s", (token, value) => {
    expect(light).toContain(`${token}: ${value};`);
  });

  it("every colour the app changes in dark mode and these pages use is set here", () => {
    const pages = [__dirname, `${__dirname}/../flowko-cancel`].flatMap((dir) =>
      readdirSync(dir)
        .filter((file) => /\.tsx?$/.test(file) && !/\.(test|fixture)\./.test(file))
        .map((file) => readFileSync(`${dir}/${file}`, "utf8"))
    );
    const tokens = readFileSync(`${__dirname}/../../../../packages/config/theme/tokens.css`, "utf8");
    /** `text-error` → --cal-text-error, by the table of its kind or else by the general one; undefined = no colour. */
    const tokenOf = (kind: string, colour: string) =>
      [kind === "divide" ? "border-color" : `${kind}-color`, "color"]
        .map((table) => new RegExp(`--${table}-${colour}: var\\((--cal-[a-z-]+)`).exec(tokens)?.[1])
        .find((token) => token !== undefined);
    const used = pages.join("\n").matchAll(/\b(text|bg|border|outline|divide)-([a-z]+(?:-[a-z]+)*)/g);
    const missing = Array.from(used, ([name, kind, colour]) => ({ name, token: tokenOf(kind, colour) }))
      .filter(({ token }) => token !== undefined && !(token in onlineTheme))
      .map(({ name }) => name);
    expect(missing).toEqual([]);
  });
});
