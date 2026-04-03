"use client";

import { experimental_useObject as useObject } from "@ai-sdk/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { pdfToPageImages } from "@/lib/pdf-to-images";
import type { FinancialDocument, FinancialEntry } from "@/lib/schema";
import { financialDocumentSchema } from "@/lib/schema";

/* ================================================================== */
/* Constants                                                           */
/* ================================================================== */

const STORAGE_KEY = "financial-extractor-history";
const MAX_HISTORY = 20;
const DEFAULT_PAGE_SIZE = 25;

const CATEGORY_ICONS: Record<string, string> = {
	income: "💰",
	tax: "🏛️",
	rent: "🏠",
	atm_withdrawal: "🏧",
	fee: "💳",
	transfer: "🔄",
	other: "❓",
};

const CATEGORY_COLORS: Record<string, string> = {
	income: "bg-green-50 border-green-200",
	tax: "bg-purple-50 border-purple-200",
	rent: "bg-orange-50 border-orange-200",
	atm_withdrawal: "bg-red-50 border-red-200",
	fee: "bg-gray-50 border-gray-200",
	transfer: "bg-teal-50 border-teal-200",
	other: "bg-gray-50 border-gray-200",
};

const TRANSACTION_MARKERS = [
	{
		key: "salary",
		icon: "💼",
		label: "Salary",
		className: "bg-indigo-50 border-indigo-200 text-indigo-700",
		patterns: [
			/\bsepa[- ]?gehaltsgutschrift\b/i,
			/\bgehaltsgutschrift\b/i,
			/\bgehalt\b/i,
			/\blohn\b/i,
			/\bsalary\b/i,
			/\bwage\b/i,
			/\bpayroll\b/i,
		],
	},
	{
		key: "lastschrift-return",
		icon: "❌",
		label: "Lastschrift-Rückgabe",
		className: "bg-rose-50 border-rose-200 text-rose-700",
		patterns: [
			/\blastschrift[- ]?r[üu]ckgabe\b/i,
			/\br[üu]cklastschrift\b/i,
			/\bchargeback\b/i,
			/\breturn(?:ed)? direct debit\b/i,
		],
	},
	{
		key: "paypal",
		icon: "🅿️",
		label: "PayPal",
		className: "bg-blue-50 border-blue-200 text-blue-700",
		patterns: [/\bpaypal\b/i],
	},
	{
		key: "amazon",
		icon: "📦",
		label: "Amazon",
		className: "bg-amber-50 border-amber-200 text-amber-700",
		patterns: [/\bamazon\b/i, /\bamzn\b/i],
	},
	{
		key: "rewe",
		icon: "🛒",
		label: "REWE",
		className: "bg-emerald-50 border-emerald-200 text-emerald-700",
		patterns: [/\brewe\b/i],
	},
	{
		key: "scalable-capital",
		icon: "📈",
		label: "Scalable Capital",
		className: "bg-sky-50 border-sky-200 text-sky-700",
		patterns: [/\bscalable(?:\s+capital)?\b/i],
	},
	{
		key: "stromanbieter",
		icon: "⚡",
		label: "Stromanbieter",
		className: "bg-yellow-50 border-yellow-200 text-yellow-700",
		patterns: [
			/\bvattenfall\b/i,
			/\bstromanbieter\b/i,
			/\benergieversorger\b/i,
			/\bstrom(?:rechnung|kosten|abschlag)?\b/i,
		],
	},
	{
		key: "lastschrift",
		icon: "🏦",
		label: "Lastschrift",
		className: "bg-cyan-50 border-cyan-200 text-cyan-700",
		patterns: [
			/\blastschrift\b/i,
			/\bsepa[- ]?lastschrift\b/i,
			/\bdirect debit\b/i,
			/\babbuchung\b/i,
			/\beinzug\b/i,
		],
	},
	{
		key: "ec",
		icon: "🏧",
		label: "EC",
		className: "bg-violet-50 border-violet-200 text-violet-700",
		patterns: [
			/\bec\b/i,
			/\bec[- ]?(karte|cash|zahlung|lastschrift|kartenzahlung)\b/i,
			/\bgirocard\b/i,
			/\bmaestro\b/i,
			/\bkartenzahlung\b/i,
		],
	},
];

/* ================================================================== */
/* Types                                                               */
/* ================================================================== */

type HistoryEntry = {
	id: string;
	pdfName: string | null;
	result: Record<string, unknown> | null;
	pageImages: string[];
	timestamp: number;
};

type TransactionMarker = Omit<(typeof TRANSACTION_MARKERS)[number], "patterns">;

type ParsedDate = {
	display: string;
	timestamp: number;
};

/* ================================================================== */
/* localStorage helpers                                                */
/* ================================================================== */

function loadHistory(): HistoryEntry[] {
	if (typeof window === "undefined") return [];
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function saveHistory(history: HistoryEntry[]) {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify(history.slice(-MAX_HISTORY)),
		);
	} catch {
		/* quota exceeded — silently ignore */
	}
}

function getTransactionMarkers(entry: FinancialEntry): TransactionMarker[] {
	const searchText = `${entry.description} ${entry.raw_text}`;
	return TRANSACTION_MARKERS.filter((marker) =>
		marker.patterns.some((pattern) => pattern.test(searchText)),
	).map(({ patterns: _patterns, ...marker }) => marker);
}

function parseFinancialDate(value: string | null | undefined): ParsedDate | null {
	if (!value) return null;

	const trimmed = value.trim();
	if (!trimmed) return null;

	const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (isoMatch) {
		const [, year, month, day] = isoMatch;
		return {
			display: `${day}.${month}.${year}`,
			timestamp: Date.UTC(Number(year), Number(month) - 1, Number(day)),
		};
	}

	const germanMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
	if (germanMatch) {
		const [, day, month, year] = germanMatch;
		const paddedDay = day.padStart(2, "0");
		const paddedMonth = month.padStart(2, "0");
		return {
			display: `${paddedDay}.${paddedMonth}.${year}`,
			timestamp: Date.UTC(
				Number(year),
				Number(paddedMonth) - 1,
				Number(paddedDay),
			),
		};
	}

	const parsed = new Date(trimmed);
	if (Number.isNaN(parsed.getTime())) return null;

	return {
		display: new Intl.DateTimeFormat("de-DE").format(parsed),
		timestamp: parsed.getTime(),
	};
}

function formatFinancialDate(value: string | null | undefined): string {
	return parseFinancialDate(value)?.display ?? value ?? "—";
}

function getFinancialDateTimestamp(value: string | null | undefined): number {
	return parseFinancialDate(value)?.timestamp ?? Number.NEGATIVE_INFINITY;
}

function normalizeSearchText(value: string): string {
	return value
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function buildEntrySearchText(
	entry: FinancialEntry,
	markers: TransactionMarker[],
): string {
	const fields = [
		entry.description,
		entry.raw_text,
		entry.category.replace(/_/g, " "),
		entry.direction.replace(/_/g, " "),
		entry.currency,
		entry.amount.toFixed(2),
		entry.amount.toString(),
		formatFinancialDate(entry.date),
		entry.date ?? "",
		`page ${entry.page_number}`,
		String(entry.page_number),
		...markers.map((marker) => marker.label),
	];
	return normalizeSearchText(fields.join(" "));
}

/* ================================================================== */
/* Warning Component                                                   */
/* ================================================================== */

function WarningBanner({
	warnings,
}: {
	warnings: Array<{ type: "error" | "warning"; message: string }>;
}) {
	if (warnings.length === 0) return null;
	return (
		<div className="space-y-2 mb-6">
			{warnings.map((w) => (
				<div
					key={w.message}
					className={`p-4 rounded-lg border-l-4 ${w.type === "error" ? "bg-red-50 border-red-400 text-red-800" : "bg-yellow-50 border-yellow-400 text-yellow-800"}`}
				>
					<span className="font-semibold">
						{w.type === "error" ? "🔴" : "🟡"}
					</span>{" "}
					{w.message}
				</div>
			))}
		</div>
	);
}

/* ================================================================== */
/* Summary Cards Component                                             */
/* ================================================================== */

function SummaryCards({ data }: { data: FinancialDocument }) {
	const { totals } = data;
	if (!totals) return null;
	return (
		<div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
			<div className="bg-gradient-to-br from-green-50 to-green-100 border border-green-200 rounded-lg p-6">
				<div className="text-sm font-semibold text-green-700 mb-2">
					💰 Total Income
				</div>
				<div className="text-3xl font-bold text-green-900">
					{totals?.total_pay_in?.toFixed(2)} {data.currency}
				</div>
				<div className="text-xs text-green-600 mt-2">
					All incoming transactions
				</div>
			</div>
			<div className="bg-gradient-to-br from-red-50 to-red-100 border border-red-200 rounded-lg p-6">
				<div className="text-sm font-semibold text-red-700 mb-2">
					💸 Total Costs
				</div>
				<div className="text-3xl font-bold text-red-900">
					{totals?.total_pay_out?.toFixed(2)} {data.currency}
				</div>
				<div className="text-xs text-red-600 mt-2">
					All outgoing transactions
				</div>
			</div>
			<div
				className={`bg-gradient-to-br ${(totals?.net_balance ?? 0) >= 0 ? "from-blue-50 to-blue-100 border-blue-200" : "from-orange-50 to-orange-100 border-orange-200"} border rounded-lg p-6`}
			>
				<div
					className={`text-sm font-semibold mb-2 ${(totals?.net_balance ?? 0) >= 0 ? "text-blue-700" : "text-orange-700"}`}
				>
					⚖️ Net Balance
				</div>
				<div
					className={`text-3xl font-bold ${(totals?.net_balance ?? 0) >= 0 ? "text-blue-900" : "text-orange-900"}`}
				>
					{totals?.net_balance?.toFixed(2)} {data.currency}
				</div>
				<div
					className={`text-xs mt-2 ${(totals?.net_balance ?? 0) >= 0 ? "text-blue-600" : "text-orange-600"}`}
				>
					{(totals?.net_balance ?? 0) >= 0
						? "Positive balance"
						: "Negative balance"}
				</div>
			</div>
		</div>
	);
}

/* ================================================================== */
/* Category Breakdown Component                                        */
/* ================================================================== */

function CategoryBreakdown({ data }: { data: FinancialDocument }) {
	const { totals } = data;
	if (!totals?.by_category) return null;
	const categories = Object.entries(totals.by_category).filter(
		([, amount]) => amount > 0,
	);
	if (categories.length === 0) return null;
	return (
		<div className="mb-8">
			<h3 className="text-lg font-semibold mb-4 text-gray-800">
				Breakdown by Category
			</h3>
			<div className="grid grid-cols-2 md:grid-cols-4 gap-3">
				{categories.map(([category, amount]) => (
					<div
						key={category}
						className={`border rounded-lg p-4 ${CATEGORY_COLORS[category]}`}
					>
						<div className="text-2xl mb-2">
							{CATEGORY_ICONS[category] || "❓"}
						</div>
						<div className="text-xs font-semibold text-gray-600 capitalize mb-1">
							{category.replace(/_/g, " ")}
						</div>
						<div className="text-lg font-bold text-gray-900">
							{amount.toFixed(2)}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}

/* ================================================================== */
/* Transactions Table Component                                        */
/* ================================================================== */

function TransactionsTable({
	entries,
	currency,
}: {
	entries: FinancialEntry[];
	currency: string;
}) {
	const [sortBy, setSortBy] = useState<"date" | "amount" | "category">("date");
	const [filterCategory, setFilterCategory] = useState<string | null>(null);
	const [searchQuery, setSearchQuery] = useState("");
	const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
	const [currentPage, setCurrentPage] = useState(1);

	const sorted = [...entries].sort((a, b) => {
		if (sortBy === "date") {
			const dateA = getFinancialDateTimestamp(a.date);
			const dateB = getFinancialDateTimestamp(b.date);
			return dateB - dateA;
		}
		if (sortBy === "amount") return b.amount - a.amount;
		return a.category.localeCompare(b.category);
	});

	const filteredByCategory = filterCategory
		? sorted.filter((e) => e.category === filterCategory)
		: sorted;
	const categories = Array.from(new Set(entries.map((e) => e.category)));
	const rows = filteredByCategory.map((entry, index) => ({
		entry,
		rowKey: `${entry.page_number}-${entry.date ?? "no-date"}-${entry.amount}-${index}`,
		markers: getTransactionMarkers(entry),
	}));
	const normalizedSearchTerms = normalizeSearchText(searchQuery)
		.split(" ")
		.filter(Boolean);
	const filteredRows =
		normalizedSearchTerms.length > 0
			? rows.filter(({ entry, markers }) => {
					const searchableText = buildEntrySearchText(entry, markers);
					return normalizedSearchTerms.every((term) =>
						searchableText.includes(term),
					);
				})
			: rows;
	const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
	const startRow =
		filteredRows.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
	const endRow =
		filteredRows.length === 0
			? 0
			: Math.min(currentPage * pageSize, filteredRows.length);
	const paginatedRows = filteredRows.slice(
		(currentPage - 1) * pageSize,
		currentPage * pageSize,
	);

	useEffect(() => {
		setCurrentPage(1);
	}, [sortBy, filterCategory, searchQuery, pageSize, entries]);

	useEffect(() => {
		if (currentPage > totalPages) {
			setCurrentPage(totalPages);
		}
	}, [currentPage, totalPages]);

	return (
		<div className="mb-8">
			<div className="mb-4 flex items-center justify-between gap-3">
				<h3 className="text-lg font-semibold text-gray-800">
					Transactions ({filteredRows.length})
				</h3>
				<div className="flex flex-wrap gap-2">
						<input
							type="search"
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder="Search all row data"
							className="min-w-56 px-3 py-2 border border-gray-300 rounded-lg text-sm"
						/>
					<select
						value={sortBy}
						onChange={(e) =>
							setSortBy(e.target.value as "date" | "amount" | "category")
						}
						className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
					>
						<option value="date">Sort by Date</option>
						<option value="amount">Sort by Amount</option>
						<option value="category">Sort by Category</option>
					</select>
					<select
						value={filterCategory || ""}
						onChange={(e) => setFilterCategory(e.target.value || null)}
						className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
					>
						<option value="">All Categories</option>
						{categories.map((cat) => (
							<option key={cat} value={cat}>
								{CATEGORY_ICONS[cat]} {cat.replace(/_/g, " ")}
							</option>
						))}
					</select>
					<select
						value={pageSize}
						onChange={(e) => setPageSize(Number(e.target.value))}
						className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
					>
						<option value={25}>25 rows</option>
						<option value={50}>50 rows</option>
						<option value={100}>100 rows</option>
					</select>
				</div>
			</div>
				<div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600">
					<p>
						Showing {startRow}-{endRow} of {filteredRows.length}
					</p>
				{totalPages > 1 && (
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
							disabled={currentPage === 1}
							className="rounded-lg border border-gray-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
						>
							Previous
						</button>
						<span>
							Page {currentPage} / {totalPages}
						</span>
						<button
							type="button"
							onClick={() =>
								setCurrentPage((page) => Math.min(totalPages, page + 1))
							}
							disabled={currentPage === totalPages}
							className="rounded-lg border border-gray-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-50"
						>
							Next
						</button>
					</div>
				)}
			</div>
			<div className="overflow-x-auto border border-gray-200 rounded-lg">
				<table className="w-full text-sm">
					<thead className="bg-gray-100 border-b border-gray-200">
						<tr>
							<th className="px-4 py-3 text-left font-semibold text-gray-700">
								Category
							</th>
							<th className="px-4 py-3 text-left font-semibold text-gray-700">
								Date
							</th>
							<th className="px-4 py-3 text-left font-semibold text-gray-700">
								Description
							</th>
							<th className="px-4 py-3 text-right font-semibold text-gray-700">
								Pay In 📈
							</th>
							<th className="px-4 py-3 text-right font-semibold text-gray-700">
								Pay Out 📉
							</th>
							<th className="px-4 py-3 text-center font-semibold text-gray-700">
								Page
							</th>
						</tr>
					</thead>
					<tbody>
							{paginatedRows.map(({ entry, markers, rowKey }) => (
									<tr
										key={rowKey}
										className={`border-b border-gray-200 ${entry.direction === "pay_in" ? "bg-green-50 hover:bg-green-100" : entry.direction === "pay_out" ? "bg-red-50 hover:bg-red-100" : "hover:bg-gray-50"}`}
									>
									<td className="px-4 py-3 align-top">
										<div className="flex flex-wrap items-center gap-2">
											<span
												className="text-xl"
												title={entry.category.replace(/_/g, " ")}
											>
												{CATEGORY_ICONS[entry.category] || "❓"}
											</span>
											{markers.map((marker) => (
												<span
													key={marker.key}
													className="text-lg"
													title={marker.label}
												>
													{marker.icon}
												</span>
											))}
										</div>
										<div className="mt-1 text-xs font-semibold text-gray-600 capitalize">
											{entry.category.replace(/_/g, " ")}
										</div>
									</td>
									<td className="px-4 py-3 align-top text-gray-600">
										{formatFinancialDate(entry.date)}
									</td>
									<td className="px-4 py-3 align-top text-gray-700">
										<div className="max-w-sm">
											<p className="break-words">{entry.description}</p>
											{markers.length > 0 && (
												<div className="mt-2 flex flex-wrap gap-1.5">
													{markers.map((marker) => (
														<span
															key={marker.key}
															className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${marker.className}`}
														>
															<span>{marker.icon}</span>
															{marker.label}
														</span>
													))}
												</div>
											)}
										</div>
									</td>
									<td className="px-4 py-3 align-top text-right font-semibold text-green-700">
										{entry.direction === "pay_in"
											? `${entry.amount.toFixed(2)} ${currency}`
											: "—"}
									</td>
									<td className="px-4 py-3 align-top text-right font-semibold text-red-700">
										{entry.direction === "pay_out"
											? `${entry.amount.toFixed(2)} ${currency}`
											: "—"}
									</td>
									<td className="px-4 py-3 align-top text-center text-gray-600">
										{entry.page_number}
									</td>
								</tr>
						))}
						{paginatedRows.length === 0 && (
							<tr>
								<td
									colSpan={6}
									className="px-4 py-8 text-center text-gray-500"
								>
									No entries match the current search and filters.
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
		</div>
	);
}

/* ================================================================== */
/* Main component                                                      */
/* ================================================================== */

export default function Home() {
	const [pdfFile, setPdfFile] = useState<File | null>(null);
	const [pdfDataUrl, setPdfDataUrl] = useState<string | null>(null);
	const [currentPageImages, setCurrentPageImages] = useState<string[]>([]);
	const [history, setHistory] = useState<HistoryEntry[]>([]);
	const [showRawJson, setShowRawJson] = useState(false);
	const [dragOver, setDragOver] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const bottomRef = useRef<HTMLDivElement>(null);
	const lastSavedObjectRef = useRef<object | null>(null);

	const { object, isLoading, error, submit } = useObject({
		api: "/api/extract",
		schema: financialDocumentSchema,
	});

	// Auto-scroll to bottom when results appear
	useEffect(() => {
		if (object) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [object]);

	// Load browser-only history after hydration so the first client render matches SSR.
	useEffect(() => {
		setHistory(loadHistory());
	}, []);

	// Handle PDF file selection
	const handlePdfSelect = useCallback(async (file: File) => {
		if (!file.type.includes("pdf")) {
			alert("Please select a PDF file");
			return;
		}
		setPdfFile(file);
		const reader = new FileReader();
		reader.onload = async (e) => {
			const dataUrl = e.target?.result as string;
			setPdfDataUrl(dataUrl);
			try {
				const images = await pdfToPageImages(dataUrl);
				setCurrentPageImages(images);
			} catch (err) {
				console.error("Error converting PDF to images:", err);
			}
		};
		reader.readAsDataURL(file);
	}, []);

	const handleDragOver = (e: React.DragEvent) => {
		e.preventDefault();
		setDragOver(true);
	};
	const handleDragLeave = () => setDragOver(false);
	const handleDrop = (e: React.DragEvent) => {
		e.preventDefault();
		setDragOver(false);
		const files = e.dataTransfer.files;
		if (files.length > 0) handlePdfSelect(files[0]);
	};

	const handleExtract = async () => {
		if (!pdfDataUrl) {
			alert("Please select a PDF first");
			return;
		}
		await submit({ pdfDataUrl, totalPages: currentPageImages.length || null });
	};

	// Save to history when extraction completes
	useEffect(() => {
		if (object && pdfFile && lastSavedObjectRef.current !== object) {
			lastSavedObjectRef.current = object;
			const entry: HistoryEntry = {
				id: Date.now().toString(),
				pdfName: pdfFile.name,
				result: object,
				pageImages: currentPageImages,
				timestamp: Date.now(),
			};
			// Persist from the state updater so this effect does not depend on `history`.
			setHistory((previousHistory) => {
				const newHistory = [entry, ...previousHistory];
				saveHistory(newHistory);
				return newHistory;
			});
		}
	}, [object, pdfFile, currentPageImages]);

		// Calculate warnings
	const warnings: Array<{ type: "error" | "warning"; message: string }> = [];
	if (object && currentPageImages.length > 0 && object.total_pages !== currentPageImages.length) {
		warnings.push({
			type: "warning",
			message: `PDF has ${currentPageImages.length} pages, but extraction reported ${object.total_pages}. Verify all pages were processed.`,
		});
	}

	if (object?.entries?.length && object.document_date_range?.to) {
		const periodEnd = parseFinancialDate(object.document_date_range.to);
		const latestEntryDateValue = object.entries.reduce<string | null>(
			(latest, entry) => {
				if (!entry?.date) return latest;
				if (!latest) return entry.date;
				return getFinancialDateTimestamp(entry.date) >
						getFinancialDateTimestamp(latest)
					? entry.date
					: latest;
			},
			null,
		);

		if (periodEnd && latestEntryDateValue) {
			const latestEntryDate = parseFinancialDate(latestEntryDateValue);
			if (
				latestEntryDate &&
				new Date(latestEntryDate.timestamp).getUTCFullYear() <
					new Date(periodEnd.timestamp).getUTCFullYear()
			) {
				warnings.push({
					type: "warning",
					message: `Latest extracted transaction is dated ${latestEntryDate.display}, but the document period ends on ${periodEnd.display}. Later pages may have been missed.`,
				});
			}
		}
	}

	if (object?.totals?.by_category) {
		const { totals } = object;
		if ((totals.total_pay_out ?? 0) > (totals.total_pay_in ?? 0)) {
			warnings.push({
				type: "error",
				message: `Costs exceed income! Deficit: ${((totals.total_pay_out ?? 0) - (totals.total_pay_in ?? 0)).toFixed(2)} ${object.currency}`,
			});
		}
		if ((totals.total_pay_in ?? 0) > 0) {
			const payIn = totals.total_pay_in ?? 1;
			const taxPct = ((totals.by_category?.tax ?? 0) / payIn) * 100;
			if (taxPct > 30)
				warnings.push({
					type: "warning",
					message: `High tax burden: ${taxPct.toFixed(1)}% of income`,
				});
			const rentPct = ((totals.by_category?.rent ?? 0) / payIn) * 100;
			if (rentPct > 30)
				warnings.push({
					type: "warning",
					message: `High rent: ${rentPct.toFixed(1)}% of income`,
				});
			const atmPct = ((totals.by_category?.atm_withdrawal ?? 0) / payIn) * 100;
			if (atmPct > 20)
				warnings.push({
					type: "warning",
					message: `High ATM withdrawals: ${atmPct.toFixed(1)}% of income`,
				});
			const feePct = ((totals.by_category?.fee ?? 0) / payIn) * 100;
			if (feePct > 5)
				warnings.push({
					type: "warning",
					message: `High fees: ${feePct.toFixed(1)}% of income`,
				});
		}
	}

	return (
		<div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
			{/* Header */}
			<div className="bg-white border-b border-gray-200 shadow-sm">
				<div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
					<h1 className="text-3xl font-bold text-gray-900">
						📊 Financial Document Analyzer
					</h1>
					<p className="text-gray-600 mt-2">
						Extract and analyze transactions from bank statements, payslips, tax
						returns, invoices, and more
					</p>
				</div>
			</div>

			{/* Main Content */}
			<div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
				{/* Upload Section */}
				<div className="bg-white rounded-lg shadow-md p-8 mb-8">
					<section
						aria-label="PDF upload area"
						onDragOver={handleDragOver}
						onDragLeave={handleDragLeave}
						onDrop={handleDrop}
						className={`border-2 border-dashed rounded-lg p-12 text-center transition-colors ${dragOver ? "border-blue-500 bg-blue-50" : "border-gray-300 bg-gray-50"}`}
					>
						<div className="text-4xl mb-4">📄</div>
						<h2 className="text-xl font-semibold text-gray-800 mb-2">
							Upload PDF Document
						</h2>
						<p className="text-gray-600 mb-6">
							Drag and drop your PDF here, or click to select
						</p>
						<input
							ref={fileInputRef}
							type="file"
							accept=".pdf"
							onChange={(e) => {
								if (e.target.files?.[0]) handlePdfSelect(e.target.files[0]);
							}}
							className="hidden"
						/>
						<button
							type="button"
							onClick={() => fileInputRef.current?.click()}
							className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-8 rounded-lg transition-colors"
						>
							Select PDF
						</button>
					</section>

					{pdfFile && (
						<div className="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
							<div className="flex justify-between items-center">
								<div>
									<p className="font-semibold text-gray-800">
										📎 {pdfFile.name}
									</p>
									<p className="text-sm text-gray-600">
										{(pdfFile.size / 1024 / 1024).toFixed(2)} MB
									</p>
								</div>
								<button
									type="button"
									onClick={handleExtract}
									disabled={isLoading}
									className="bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white font-semibold py-2 px-6 rounded-lg transition-colors"
								>
									{isLoading ? "Extracting..." : "Extract Transactions"}
								</button>
							</div>
						</div>
					)}

					{error && (
						<div className="mt-6 p-4 bg-red-50 border border-red-200 rounded-lg text-red-800">
							<p className="font-semibold">Error:</p>
							<p className="text-sm">{error.message}</p>
						</div>
					)}
				</div>

				{/* Page Thumbnails */}
				{currentPageImages.length > 0 && (
					<div className="bg-white rounded-lg shadow-md p-6 mb-8">
						<h3 className="text-lg font-semibold text-gray-800 mb-4">
							PDF Pages ({currentPageImages.length})
						</h3>
						<div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
							{currentPageImages.map((img, idx) => (
								<div
									// biome-ignore lint/suspicious/noArrayIndexKey: PDF pages are stable, ordered, and never reordered
									key={`pdf-page-${idx}`}
									className="border border-gray-200 rounded-lg overflow-hidden"
								>
									{/* Using native <img> with base64 data URLs for PDF page thumbnails.
										Technical reason: Next.js Image cannot optimize data URLs from client-side PDF conversions.
										This is unavoidable when converting PDFs to images on the client. */}
									{ }
									{/* biome-ignore lint/performance/noImgElement: base64 PDFs require native img */}
									<img
										src={img}
										alt={`Page ${idx + 1}`}
										className="w-full h-auto"
										loading="lazy"
									/>
									<div className="text-center text-xs font-semibold text-gray-600 bg-gray-50 py-1">
										Page {idx + 1}
									</div>
								</div>
							))}
						</div>
					</div>
				)}

				{/* Results Section */}
				{object?.document_type && object.totals && object.entries && (
					<div className="bg-white rounded-lg shadow-md p-8">
						{/* Document Info */}
						<div className="mb-8 pb-6 border-b border-gray-200">
							<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
								<div>
									<p className="text-sm text-gray-600">Document Type</p>
									<p className="text-lg font-semibold text-gray-900 capitalize">
										{object.document_type.replace(/_/g, " ")}
									</p>
								</div>
								{object.account_holder && (
									<div>
										<p className="text-sm text-gray-600">Account Holder</p>
										<p className="text-lg font-semibold text-gray-900">
											{object.account_holder}
										</p>
									</div>
								)}
									{object.document_date_range?.from && (
										<div>
											<p className="text-sm text-gray-600">Period</p>
											<p className="text-lg font-semibold text-gray-900">
												{formatFinancialDate(object.document_date_range.from)}{" "}
												-{" "}
												{object.document_date_range.to
													? formatFinancialDate(object.document_date_range.to)
													: "Present"}
											</p>
										</div>
								)}
							</div>
							<p className="text-gray-700 mt-4 italic">{object.summary}</p>
						</div>

						<WarningBanner warnings={warnings} />
						<SummaryCards data={object as FinancialDocument} />
						<CategoryBreakdown data={object as FinancialDocument} />

						{object.entries.length > 0 && (
							<TransactionsTable
								entries={object.entries as FinancialEntry[]}
								currency={object.currency ?? "EUR"}
							/>
						)}

						<div className="mt-8 pt-6 border-t border-gray-200">
							<button
								type="button"
								onClick={() => setShowRawJson(!showRawJson)}
								className="text-sm text-blue-600 hover:text-blue-800 font-semibold"
							>
								{showRawJson ? "Hide" : "Show"} Raw JSON
							</button>
							{showRawJson && (
								<pre className="mt-4 bg-gray-900 text-gray-100 p-4 rounded-lg overflow-x-auto text-xs">
									{JSON.stringify(object, null, 2)}
								</pre>
							)}
						</div>
					</div>
				)}

				{isLoading && (
					<div className="bg-white rounded-lg shadow-md p-8 text-center">
						<div className="inline-block">
							<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mb-4" />
							<p className="text-gray-700 font-semibold">
								Extracting transactions from your document...
							</p>
							<p className="text-gray-600 text-sm mt-2">
								This may take a moment depending on the document size
							</p>
						</div>
					</div>
				)}

				{/* History Section */}
				{history.length > 0 && !object && (
					<div className="bg-white rounded-lg shadow-md p-8 mt-8">
						<h3 className="text-lg font-semibold text-gray-800 mb-4">
							Recent Extractions
						</h3>
						<div className="space-y-2">
							{history.slice(0, 5).map((entry) => (
								<button
									key={entry.id}
									type="button"
									onClick={() => {
										setPdfFile(new File([], entry.pdfName || "document.pdf"));
										setCurrentPageImages(entry.pageImages);
									}}
									className="w-full text-left p-3 hover:bg-gray-50 border border-gray-200 rounded-lg transition-colors"
								>
									<p className="font-semibold text-gray-800">
										{entry.pdfName || "Unknown"}
									</p>
									<p className="text-sm text-gray-600">
										{new Date(entry.timestamp).toLocaleDateString("de-DE")} -{" "}
										{Object.hasOwn(entry.result || {}, "totals")
											? (
												entry.result as Partial<FinancialDocument>
											)?.totals?.total_pay_in?.toFixed(2)
											: "N/A"}{" "}
										{Object.hasOwn(entry.result || {}, "currency")
											? (entry.result as Partial<FinancialDocument>)?.currency
											: "—"}
									</p>
								</button>
							))}
						</div>
					</div>
				)}

				<div ref={bottomRef} />
			</div>
		</div>
	);
}
