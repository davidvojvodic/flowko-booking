import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ONLINE_TOKENS } from "./theme";

// Flowko U41: the booking page carries its own copy of the app's colours; this keeps the two the same.
describe("the colours of the booking page (U41)", () => {
  const css = readFileSync(`${__dirname}/../../styles/flowko-theme.css`, "utf8");
  const light = css.slice(css.indexOf(":root:not(.dark)"), css.indexOf("}"));

  it.each(Object.entries(ONLINE_TOKENS).filter(([token]) => token !== "--cal-bg"))("%s", (token, value) => {
    expect(light).toContain(`${token}: ${value};`);
  });
});
