import type { PluginSdk } from "@kilo-desktop/kernel";

import { KiloTerms } from "@kilo-desktop/plugin-core/contracts";

import { OnboardingStep } from "../../contracts";
import { welcomeStep } from "./onboarding/steps";

/**
 * The account area's welcome (terms) onboarding step. The onboarding step needs
 * kilo.core: without it there are no terms to accept, and a required welcome
 * step would cover the app for good, so it is left out.
 */
export function activateAccount(sdk: PluginSdk): void {
	if (sdk.domainObjects.get(KiloTerms))
		sdk.extensions.implement(OnboardingStep, "welcome", welcomeStep);
}
