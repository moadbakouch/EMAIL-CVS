import { useCallback, useState } from "react";
import { uploadCvs } from "../lib/api";
import { useCandidateStore } from "../stores/useCandidateStore";

export type UploadState =
  | { kind: "idle" }
  | { kind: "uploading"; total: number }
  | { kind: "done"; saved: number; skipped: number }
  | { kind: "error"; message: string };

export function useCvUpload() {
  const [state, setState] = useState<UploadState>({ kind: "idle" });

  const upload = useCallback(async (files: FileList | File[] | null) => {
    if (!files) return;
    const list = Array.from(files);
    if (list.length === 0) return;

    setState({ kind: "uploading", total: list.length });
    try {
      const result = await uploadCvs(list);
      setState({ kind: "done", saved: result.count, skipped: result.skipped.length });
      if (result.count > 0) {
        useCandidateStore.getState().refreshAfterIndexing();
      }
      window.setTimeout(() => setState({ kind: "idle" }), 4000);
    } catch (error) {
      setState({
        kind: "error",
        message: error instanceof Error ? error.message : "Upload failed",
      });
      window.setTimeout(() => setState({ kind: "idle" }), 4000);
    }
  }, []);

  return { state, upload };
}
