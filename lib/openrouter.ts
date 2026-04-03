import { createOpenRouter } from "@openrouter/ai-sdk-provider";

export const VISION_MODEL_ID = "google/gemini-3-flash-preview";

const openrouter = createOpenRouter({
	apiKey: process.env.OPENROUTER_API_KEY,
});

export function getVisionModel() {
	return openrouter.chat(VISION_MODEL_ID);
}
