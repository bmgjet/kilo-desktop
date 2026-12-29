import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";

vi.mock("@kilo-desktop/kernel/web", () => ({
	useDomainObjectState: () => undefined,
}));

vi.mock("../usage/use-session-model-usage", () => ({
	useComposerUsageView: () => undefined,
}));

vi.mock("../usage/use-context-timeline", () => ({
	useContextTimeline: () => ({
		points: [],
		compactions: 0,
		peakUsed: 0,
		contextWindow: 0,
	}),
}));

vi.mock("../usage/SpeedStatsButton", () => ({
	SpeedStatsButton: () => null,
}));

vi.mock("./composer-actions", () => ({
	ComposerActionSlotView: () => null,
	useComposerContext: () => ({ directory: "/projects/app", workspaceId: "w-app" }),
}));

import { ComposerFooter } from "./composer-footer";

afterEach(() => cleanup());

describe("ComposerFooter", () => {
	it("keeps the context timeline trigger visible and high contrast without usage", async () => {
		render(<ComposerFooter />);
		const trigger = page.getByTestId("kilo-context-timeline-trigger");
		await expect.element(trigger).toBeVisible();
		const element = trigger.element();
		const footer = element.closest('[data-qa-id="kilo-composer-footer"]');
		const overlay = footer?.querySelector<HTMLElement>(':scope > div[aria-hidden="true"]');
		if (!overlay) throw new Error("No composer footer background found");
		overlay.style.pointerEvents = "auto";
		const probe = document.createElement("span");
		probe.className = "text-foreground";
		document.body.append(probe);
		onTestFinished(() => {
			overlay.style.pointerEvents = "";
			probe.remove();
		});

		const bounds = element.getBoundingClientRect();
		const topElement = document.elementFromPoint(
			bounds.x + bounds.width / 2,
			bounds.y + bounds.height / 2,
		);
		expect(topElement === element || element.contains(topElement)).toBe(true);
		expect(getComputedStyle(element).color).toBe(getComputedStyle(probe).color);
	});
});
