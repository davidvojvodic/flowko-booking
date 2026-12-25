// Flowko U41: /<business>/zasebnost, the salon's privacy notice as plain text with its name and address above.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { localeT } from "../flowko-settings/settings.fixture";
import PrivacyNoticeView from "./privacy-notice-view";

vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: localeT("sl") }) }));

describe("the salon's privacy notice (U41)", () => {
  it("stands under the salon's name and address and keeps its paragraphs", () => {
    const text = "Kdo smo\nSalon Lina\n\nKaj hranimo";
    const { container } = render(
      <PrivacyNoticeView notice={{ name: "Salon Lina & Maja", address: "Lipova ulica 8, Celje", text }} />
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Salon Lina & Maja");
    expect(screen.getByText("Lipova ulica 8, Celje")).toBeVisible();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Obvestilo o zasebnosti");
    const paragraphs = Array.from(container.querySelectorAll("main p"));
    expect(paragraphs.map((p) => p.textContent)).toEqual(["Kdo smo\nSalon Lina", "Kaj hranimo"]);
    for (const paragraph of paragraphs) expect(paragraph).toHaveClass("whitespace-pre-wrap");
  });

  it("code, tags and addresses in it are plain letters: nothing runs, nothing is a link", () => {
    const text =
      '<script>alert(1)</script>\n\n<img src=x onerror="alert(1)"> <b>krepko</b> &amp;\n\nhttps://a.si [a](javascript:alert(1))';
    const { container } = render(<PrivacyNoticeView notice={{ name: "Salon Lina", address: null, text }} />);
    expect(Array.from(container.querySelectorAll("main p")).map((p) => p.textContent)).toEqual(
      text.split("\n\n")
    );
    expect(container.querySelector("script, img, b, a")).toBeNull();
  });
});
