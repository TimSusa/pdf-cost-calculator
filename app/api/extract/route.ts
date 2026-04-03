import { streamObject } from "ai";
import { getVisionModel } from "@/lib/openrouter";
import { financialDocumentSchema } from "@/lib/schema";
import { FINANCIAL_DOCUMENT_SYSTEM_PROMPT } from "@/lib/system-prompt";

export async function POST(req: Request) {
	const { pdfDataUrl } = (await req.json()) as {
		pdfDataUrl: string | null;
	};

	const textPart = {
		type: "text" as const,
		text: 'Extract all financial transactions from this document. Classify each transaction by category (income, tax, rent, atm_withdrawal, fee, transfer, other) and direction (pay_in or pay_out). Treat salary and wages as "income". Keep merchant and payment clues in the output, for example PayPal Lastschrift, Amazon Lastschrift, REWE, Scalable Capital, Vattenfall, EC, Girocard, and Kartenzahlung.',
	};

	const content = pdfDataUrl
		? [
				{
					type: "file" as const,
					data: pdfDataUrl,
					mediaType: "application/pdf" as const,
				},
				textPart,
			]
		: [textPart];

	const result = streamObject({
		model: getVisionModel(),
		system: FINANCIAL_DOCUMENT_SYSTEM_PROMPT,
		messages: [{ role: "user" as const, content }],
		schema: financialDocumentSchema,
	});

	return result.toTextStreamResponse();
}
