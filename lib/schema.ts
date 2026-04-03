import { z } from "zod";

/* ================================================================== */
/* Financial Entry Schema — one transaction per entry                 */
/* ================================================================== */

export const financialEntrySchema = z.object({
	page_number: z
		.number()
		.describe("1-indexed page number where this entry was found"),
	description: z
		.string()
		.describe(
			"What this transaction represents, extracted from surrounding text context",
		),
	amount: z.number().describe("Numeric value of the transaction"),
	currency: z.string().describe("Currency code, e.g. 'EUR', 'USD', 'CHF'"),
	direction: z
		.enum(["pay_in", "pay_out", "neutral"])
		.describe("Whether this is money coming in, going out, or neutral"),
	category: z
		.enum([
			"tax",
			"income",
			"rent",
			"atm_withdrawal",
			"fee",
			"transfer",
			"other",
		])
		.describe("Classification of the transaction"),
	date: z
		.string()
		.nullable()
		.describe("ISO date string (YYYY-MM-DD) if found, or null"),
	raw_text: z
		.string()
		.describe("Exact text snippet from the PDF where this number was found"),
});

/* ================================================================== */
/* Totals by Category                                                  */
/* ================================================================== */

export const categoryTotalsSchema = z.object({
	tax: z.number().describe("Total taxes"),
	income: z.number().describe("Total income, including salary/wages"),
	rent: z.number().describe("Total rent payments"),
	atm_withdrawal: z.number().describe("Total ATM withdrawals"),
	fee: z.number().describe("Total fees"),
	transfer: z.number().describe("Total transfers"),
	other: z.number().describe("Total other transactions"),
});

/* ================================================================== */
/* Financial Document Schema — root extraction result                 */
/* ================================================================== */

export const financialDocumentSchema = z.object({
	document_type: z
		.enum([
			"bank_statement",
			"payslip",
			"tax_return",
			"invoice",
			"receipt",
			"utility_bill",
			"unknown",
		])
		.describe("Type of financial document"),

	document_date_range: z
		.object({
			from: z.string().nullable().describe("Start date (ISO format) or null"),
			to: z.string().nullable().describe("End date (ISO format) or null"),
		})
		.describe("Date range covered by the document"),

	account_holder: z
		.string()
		.nullable()
		.describe("Name of account holder if found, or null"),
	account_number: z
		.string()
		.nullable()
		.describe("Masked account number if found, or null"),

	currency: z
		.string()
		.describe("Primary currency used in the document, e.g. 'EUR'"),
	total_pages: z.number().describe("Total number of pages in the PDF"),

	summary: z
		.string()
		.describe(
			"Human-readable 2-3 sentence summary of the document and key findings",
		),

	entries: z
		.array(financialEntrySchema)
		.describe("All extracted financial transactions"),

	totals: z
		.object({
			total_pay_in: z.number().describe("Sum of all pay-in transactions"),
			total_pay_out: z.number().describe("Sum of all pay-out transactions"),
			net_balance: z.number().describe("total_pay_in minus total_pay_out"),
			by_category: categoryTotalsSchema.describe(
				"Totals broken down by category",
			),
		})
		.describe("Summary totals"),
});

export type FinancialEntry = z.infer<typeof financialEntrySchema>;
export type FinancialDocument = z.infer<typeof financialDocumentSchema>;
