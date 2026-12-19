import { describe, expect, it } from "vitest";
import { UploadRefused, sendFile, uploadProblem, type SocialUploadLimits, type UploadTransport } from "./social-upload";

const limits: SocialUploadLimits = { videoMb: 2048, imageMb: 50, documentMb: 50, ceilingMb: 20480, chunkBytes: 4, canEdit: false };
const MB = 1024 * 1024;

const read = (data: Blob) => new Promise<Uint8Array>((resolve, reject) => {
  const reader = new FileReader();
  reader.addEventListener("load", () => { if (reader.result instanceof ArrayBuffer) resolve(new Uint8Array(reader.result)); else reject(new Error("unreadable")); });
  reader.addEventListener("error", () => reject(new Error("unreadable")));
  reader.readAsArrayBuffer(data);
});

/** A server that stores pieces in memory; `fail` decides which piece calls lose their connection. */
function server(fail: (call: number) => "before" | "after" | null = () => null) {
  let stored = new Uint8Array(0), calls = 0, status = "uploading";
  const sizes: number[] = [];
  const transport: UploadTransport = {
    start: async () => ({ uploadId: "u1", chunkBytes: 4, received: 0 }),
    status: async () => ({ status, received: stored.length, chunkBytes: 4, fileId: status === "complete" ? "file-1" : null }),
    piece: async (_id, offset, data) => {
      calls += 1;
      const how = fail(calls);
      if (how === "before") throw new TypeError("network");
      if (offset !== stored.length) return { ok: false, received: stored.length };
      const bytes = await read(data);
      sizes.push(bytes.length);
      stored = Uint8Array.from([...stored, ...bytes]);
      if (how === "after") throw new TypeError("network");
      return { ok: true, received: stored.length };
    },
    finish: async () => { status = "complete"; return { id: "file-1" }; },
    cancel: async () => ({ ok: true }),
  };
  return { transport, sizes, bytes: () => stored, calls: () => calls, close: () => { status = "cancelled"; stored = new Uint8Array(0); } };
}
const content = Uint8Array.from({ length: 10 }, (_, i) => i + 1);
const file = () => new File([content], "clip.mp4", { type: "video/mp4" });
const input = (over: Partial<Parameters<typeof sendFile>[1]> = {}) => ({ taskId: "t1", kind: "work" as const, file: file(), signal: new AbortController().signal, wait: async () => undefined, ...over });

describe("large file upload", () => {
  it("sends a file in pieces and reports progress", async () => {
    const s = server();
    const progress: number[] = [];
    expect(await sendFile(s.transport, input({ onProgress: (sent) => progress.push(sent) }))).toBe("file-1");
    expect(s.sizes).toEqual([4, 4, 2]);
    expect([...s.bytes()]).toEqual([...content]);
    expect(progress).toEqual([0, 4, 8, 10]);
  });

  it("tries a failed piece again and never stores a piece twice when only the reply was lost", async () => {
    const s = server((call) => (call === 2 ? "before" : call === 4 ? "after" : null));
    expect(await sendFile(s.transport, input())).toBe("file-1");
    expect([...s.bytes()]).toEqual([...content]);
  });

  it("stops after repeated failures and Retry carries on from where it stopped", async () => {
    const s = server((call) => (call >= 2 && call <= 5 ? "before" : null));
    let uploadId = "";
    await expect(sendFile(s.transport, input({ onStarted: (id) => { uploadId = id; } }))).rejects.toThrow("Press Retry");
    expect(s.bytes().length).toBe(4);
    const before = s.calls();
    expect(await sendFile(s.transport, input({ resume: uploadId }))).toBe("file-1");
    expect([...s.bytes()]).toEqual([...content]);
    // Only the missing pieces were sent again.
    expect(s.calls() - before).toBe(2);
  });

  it("starts again when the earlier upload was closed, and returns a finished upload without sending anything", async () => {
    const s = server();
    await sendFile(s.transport, input());
    const calls = s.calls();
    expect(await sendFile(s.transport, input({ resume: "u1" }))).toBe("file-1");
    expect(s.calls()).toBe(calls);
    s.close();
    expect(await sendFile(s.transport, input({ resume: "u1" }))).toBe("file-1");
    expect([...s.bytes()]).toEqual([...content]);
  });

  it("stops at once when cancelled or when the server refuses the upload", async () => {
    const controller = new AbortController();
    const s = server();
    await expect(sendFile(s.transport, input({ signal: controller.signal, onProgress: (sent) => { if (sent === 4) controller.abort(); } }))).rejects.toThrow();
    expect(s.bytes().length).toBe(4);
    const refused = server();
    refused.transport.piece = async () => { throw new UploadRefused("You do not have permission."); };
    await expect(sendFile(refused.transport, input())).rejects.toThrow("You do not have permission.");
  });

  it("refuses a wrong type or a file above the limit for its type before sending", () => {
    expect(uploadProblem({ name: "raw.mov", type: "", size: 1500 * MB }, limits)).toBeNull();
    expect(uploadProblem({ name: "big.mp4", type: "video/mp4", size: 2049 * MB }, limits)).toContain("2 GB");
    expect(uploadProblem({ name: "photo.jpg", type: "image/jpeg", size: 51 * MB }, limits)).toContain("50 MB");
    expect(uploadProblem({ name: "notes.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1000 }, limits)).toContain("Only JPG");
    expect(uploadProblem({ name: "empty.mp4", type: "video/mp4", size: 0 }, limits)).toBe("This file is empty.");
  });
});
