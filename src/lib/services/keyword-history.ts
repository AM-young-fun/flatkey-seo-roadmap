import "server-only";

// Both modules initialize the frozen review manifests. Keep that CPU work
// and the database reads outside the assigned list's startup path.
export async function readKeywordHistory() {
  const [{loadNovemberSecondKeywordCapture},{approvedCaptureRankedWords}]=await Promise.all([
    import("./approved-weekly-keyword-capture"),
    import("../approved-weekly-keyword-capture"),
  ]);
  const capture=await loadNovemberSecondKeywordCapture();
  return capture?.complete ? approvedCaptureRankedWords(capture) : null;
}
