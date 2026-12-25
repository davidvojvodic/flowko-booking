import { describe, expect, it } from "vitest";
import { printPhone } from "./printPhone";

describe("printPhone (Flowko U32a)", () => {
  it.each([
    ["+38641123456", "041 123 456"],
    ["+38670123456", "070 123 456"],
    ["+38612345678", "01 234 56 78"],
    ["+38651123456", "051 123 456"],
    ["+385911234567", "+385911234567"],
    ["+3864112345", "+3864112345"],
  ])("%s prints as %s", (stored, printed) => {
    expect(printPhone(stored)).toBe(printed);
  });
});
