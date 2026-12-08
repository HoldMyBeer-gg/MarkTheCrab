import { test, expect } from "@playwright/test";
import { openApp, setDoc, openSettings, chooseTheme, chooseTypedFont, computed } from "./helpers.js";

const SCENE = [
  "INT. RESTAURANT - NIGHT",
  "",
  "Candles. Two margaritas, one of them untouched at $9 a glass, $18 for both.",
  "",
  "MARA",
  "(setting the box down)",
  "You kept the receipt?",
  "",
].join("\n");

// Drop a file on the window the way a file manager does. The browser build
// gets no path, so the tab carries the file's name and nothing else.
async function dropFile(page, name, text) {
  const dataTransfer = await page.evaluateHandle(({ name, text }) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], name, { type: "text/plain" }));
    return dt;
  }, { name, text });
  await page.dispatchEvent("body", "drop", { dataTransfer });
}

const px = async (locator, prop) => parseFloat(await computed(locator, prop));

test.describe("fountain", () => {
  test("a dropped .fountain file previews as a screenplay", async ({ page }) => {
    await openApp(page);
    await dropFile(page, "sides.fountain", SCENE);

    await expect(page.locator("#preview .fountain-scene-heading")).toHaveText("INT. RESTAURANT - NIGHT");
    await expect(page.locator("#preview .fountain-character")).toHaveText("MARA");
    await expect(page.locator("#preview .fountain-parenthetical")).toHaveText("(setting the box down)");
    await expect(page.locator("#preview .fountain-dialogue")).toHaveText("You kept the receipt?");
  });

  test("the page layout holds under a theme and a chosen preview font", async ({ page }) => {
    await openApp(page);
    await dropFile(page, "sides.fountain", SCENE);
    await expect(page.locator("#preview .fountain-dialogue")).toBeVisible();

    await chooseTheme(page, "solarized-dark");
    await expect.poll(() => computed(page.locator("#preview-pane"), "backgroundColor")).toBe("rgb(0, 43, 54)");
    await openSettings(page);
    await chooseTypedFont(page, "settings-preview-font-select", "Georgia");
    await page.keyboard.press("Escape");

    const action = page.locator("#preview .fountain-action");
    const character = page.locator("#preview .fountain-character");
    const dialogue = page.locator("#preview .fountain-dialogue");
    for (const el of [action, character, dialogue]) {
      expect(await computed(el, "fontFamily")).toMatch(/Courier/);
    }
    // Dialogue sits inside the action margin, the cue further in still.
    const actionLeft = await px(action, "marginLeft");
    const dialogueLeft = await px(dialogue, "marginLeft");
    const characterLeft = await px(character, "marginLeft");
    expect(dialogueLeft).toBeGreaterThan(actionLeft);
    expect(characterLeft).toBeGreaterThan(dialogueLeft);
    // Sixty characters across: the action column is as wide as 60 zeros.
    const sixty = await page.locator("#preview .fountain").evaluate((el) => {
      const probe = document.createElement("span");
      probe.textContent = "0".repeat(60);
      probe.style.visibility = "hidden";
      probe.style.whiteSpace = "pre";
      el.appendChild(probe);
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      return width;
    });
    expect(Math.abs((await px(page.locator("#preview .fountain"), "width")) - sixty)).toBeLessThan(1.5);
  });

  test("bold and italic survive the layout's font reset", async ({ page }) => {
    await openApp(page);
    await dropFile(page, "sides.fountain", "DEAN\nI'm a **very** slow *reader*, Mara.\n");
    await chooseTheme(page, "solarized-dark");
    await expect.poll(() => computed(page.locator("#preview-pane"), "backgroundColor")).toBe("rgb(0, 43, 54)");

    const weight = await computed(page.locator("#preview .fountain-dialogue strong"), "fontWeight");
    expect(Number(weight)).toBeGreaterThanOrEqual(600);
    expect(await computed(page.locator("#preview .fountain-dialogue em"), "fontStyle")).toBe("italic");
    expect(Number(await computed(page.locator("#preview .fountain-dialogue"), "fontWeight"))).toBeLessThan(600);
  });

  test("prices in a screenplay are not taken for math", async ({ page }) => {
    await openApp(page);
    await dropFile(page, "sides.fountain", SCENE);
    await expect(page.locator("#preview .fountain-action")).toContainText("$9 a glass, $18 for both");
    await expect(page.locator("#preview .katex")).toHaveCount(0);
  });

  test("the editor colours the script by element", async ({ page }) => {
    await openApp(page);
    await dropFile(page, "sides.fountain", SCENE);
    await expect(page.locator(".cm-line.cm-fountain-scene")).toHaveText("INT. RESTAURANT - NIGHT");
    await expect(page.locator(".cm-line.cm-fountain-character")).toHaveText("MARA");
  });

  test("an untitled tab stays Markdown", async ({ page }) => {
    await openApp(page);
    await setDoc(page, "MARA\nYou kept the receipt?");
    await expect(page.locator("#preview p")).toContainText("You kept the receipt?");
    await expect(page.locator("#preview .fountain")).toHaveCount(0);
    await expect(page.locator(".cm-fountain-character")).toHaveCount(0);
  });
});
