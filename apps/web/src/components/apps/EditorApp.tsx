"use client";

import { IdeWorkspace } from "@/src/components/apps/editor/IdeWorkspace";
import { TextEditor } from "@/src/components/apps/editor/TextEditor";
import { useWindowManager, type WindowPayload } from "@/src/components/window/window-context";

export function EditorApp({ payload, windowId }: { payload?: WindowPayload; windowId: string }) {
  const { closeWindow } = useWindowManager();
  // Opened on a specific file (Edit from Files/Viewer): keep one Editor window per file.
  if (payload?.filePath) {
    return (
      <TextEditor
        filePath={payload.filePath}
        fileName={payload.fileName || payload.filePath.split("/").pop() || payload.filePath}
        windowId={windowId}
        onClose={() => closeWindow(windowId)}
      />
    );
  }
  return <IdeWorkspace payload={payload} windowId={windowId} />;
}
