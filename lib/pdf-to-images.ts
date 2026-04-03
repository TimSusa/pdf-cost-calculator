/* ------------------------------------------------------------------ */
/* PDF → PNG page images (client-only, in-memory via canvas)           */
/* ------------------------------------------------------------------ */

/**
 * Converts every page of a PDF to a base64-encoded PNG data-URL.
 * Runs entirely in-memory on the client (canvas → toDataURL).
 *
 * pdfjs-dist is imported dynamically so this module never loads on the
 * server (where DOMMatrix / Canvas don't exist).
 *
 * @param dataUrl  Data URL string (data:application/pdf;base64,...) or ArrayBuffer
 * @param scale    Render scale factor (1.5 = good balance of clarity vs size)
 * @returns        Array of `data:image/png;base64,…` strings, one per page
 */
export async function pdfToPageImages(
	dataUrl: string | ArrayBuffer,
	scale = 1.5,
): Promise<string[]> {
	const pdfjsLib = await import("pdfjs-dist");

	// Point worker at the copy in public/ (no CDN)
	pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

	// Convert data URL to Uint8Array if needed
	let pdfData: Uint8Array | ArrayBuffer;
	if (typeof dataUrl === "string" && dataUrl.startsWith("data:")) {
		// Extract base64 from data URL
		const base64 = dataUrl.split(",")[1];
		const binary = atob(base64);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i);
		}
		pdfData = bytes;
	} else {
		pdfData = dataUrl as ArrayBuffer;
	}

	const pdf = await pdfjsLib.getDocument({ data: pdfData }).promise;
	const images: string[] = [];

	for (let i = 1; i <= pdf.numPages; i++) {
		const page = await pdf.getPage(i);
		const viewport = page.getViewport({ scale });

		const canvas = document.createElement("canvas");
		canvas.width = viewport.width;
		canvas.height = viewport.height;

		await page.render({ canvas, viewport }).promise;

		images.push(canvas.toDataURL("image/png"));

		// Release memory immediately
		canvas.width = 0;
		canvas.height = 0;
	}

	return images;
}
