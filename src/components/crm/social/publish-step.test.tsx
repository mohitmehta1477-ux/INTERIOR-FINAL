import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SocialPublishJob, SocialPublishing, SocialTask } from "@/lib/crm/social";
import { PostComposer } from "./PostComposer";
import { TaskGrid } from "./TaskGrid";
import { approvedContent, statusText } from "./shared";
import { platformState } from "./post-formats";

const task = (status: string): SocialTask => ({ id: status, title: `Reel ${status}`, category: "social_media", priority: "high", instructions: "", assignee_id: "e", manager_id: "m", assignee: "Editor", status, target: 1, delivered: 1, quality: null, start_at: "2026-12-01T00:00:00.000Z", deadline: "2026-12-20T00:00:00.000Z", created_at: "2026-12-01T00:00:00.000Z", started_at: null, submitted_at: null, approved_at: null, completed_at: null, published_at: null, group_id: null, needs_shoot: false, videographer_id: null, videographer: null, shoot_status: null, shoot_location: null, footage_url: null, blocked_by: null, blocked_title: null, blocked_status: null, subtasks_total: 0, subtasks_done: 0, tracked_seconds: 0, running: false, deadline_requests: 0 });

const job: SocialPublishJob = { platform: "youtube", status: "pending", runAt: null, attempts: 0, failure: null, url: null, finishedAt: null, caption: "", title: "", fileId: null, fileName: null, format: "video", visibility: null, stage: null, externalId: null, extraFiles: [], thumbnailName: null, tags: [] };

const publishing = (over: Partial<SocialPublishing> = {}): SocialPublishing => ({
  enabled: true, canManage: true, log: [], platforms: ["youtube", "facebook"], media: {}, carousel: {}, thumbnails: {}, formats: { youtube: ["video"], facebook: ["text", "image"], instagram: ["image"] }, jobs: [],
  accounts: [{ platform: "youtube", connected: true, name: "Studio", needsReconnect: false }, { platform: "facebook", connected: true, name: null, needsReconnect: false }, { platform: "instagram", connected: false, name: null, needsReconnect: false }],
  ...over,
});
const form = (data: SocialPublishing) => render(<QueryClientProvider client={new QueryClient()}><PostComposer taskId="t" files={[]} data={data} onQueued={async () => {}} /></QueryClientProvider>);

describe("Publishing step after approval", () => {
  it("names approved work as ready to publish and leaves other stages as they are", () => {
    expect(statusText("approved")).toBe("Approved · ready to publish");
    expect(statusText("under_review")).toBe("Under review");
  });

  it("puts a Publish button only on approved work, and only for someone who may publish", () => {
    const onOpen = vi.fn(), onPublish = vi.fn();
    const { rerender } = render(<TaskGrid tasks={[task("approved"), task("under_review")]} onOpen={onOpen} onPublish={onPublish} empty="" />);
    expect(screen.getAllByText("Publish")).toHaveLength(1);
    screen.getByRole("button", { name: /Reel approved/ }).click();
    screen.getByRole("button", { name: /Reel under_review/ }).click();
    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    rerender(<TaskGrid tasks={[task("approved")]} onOpen={onOpen} empty="" />);
    expect(screen.queryByText("Publish")).toBeNull();
  });

  it("holds back only the platform that is not connected", () => {
    const data = publishing();
    expect(platformState(data, "youtube")).toEqual({ status: "Connected · Studio", blocked: null });
    expect(platformState(data, "facebook").blocked).toBeNull();
    expect(platformState(data, "instagram")).toMatchObject({ status: "Not connected" });
    expect(platformState(data, "instagram").blocked).toContain("not connected");
  });

  it("holds every platform back while automatic publishing is off, and a platform that already has a post", () => {
    expect(platformState(publishing({ enabled: false }), "youtube").blocked).toContain("switched off");
    const busy = publishing({ jobs: [{ ...job, platform: "youtube", status: "published" }, { ...job, platform: "facebook", status: "failed" }] });
    expect(platformState(busy, "youtube").blocked).toContain("already has a post");
    expect(platformState(busy, "facebook").blocked).toBeNull();
  });

  it("always shows the form with all three platforms, Publish now and Schedule publishing, also when nothing is connected", () => {
    form(publishing({ enabled: false, platforms: [], accounts: [] }));
    for (const name of ["YouTube", "Facebook", "Instagram"]) expect(screen.getByRole("checkbox", { name: new RegExp(name) })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Publish now" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Schedule publishing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish now" })).toBeDisabled();
  });

  it("gives each ticked platform its own text, hashtags and time, and sends only the connected one", () => {
    form(publishing());
    fireEvent.click(screen.getByRole("checkbox", { name: /Facebook/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Instagram/ }));
    const facebook = within(screen.getByRole("group", { name: "Facebook post" }));
    const instagram = within(screen.getByRole("group", { name: "Instagram post" }));
    fireEvent.change(facebook.getByLabelText(/Caption/), { target: { value: "Only for Facebook" } });
    expect(instagram.getByLabelText(/Caption/)).toHaveValue("");
    expect(facebook.getByLabelText(/Hashtags/)).toBeInTheDocument();
    fireEvent.click(instagram.getByRole("radio", { name: "Schedule publishing" }));
    expect(facebook.getByRole("radio", { name: "Publish now" })).toBeChecked();
    expect(instagram.getByRole("status")).toHaveTextContent("not connected");
    expect(screen.getByRole("button", { name: "Publish now" })).toBeEnabled();
  });

  it("keeps work forwarded to the Head, or still under review, out of Approved content", () => {
    expect(approvedContent(["submitted", "under_review", "head_review", "revision_required", "approved", "scheduled"].map(task)).map((t) => t.status)).toEqual(["approved"]);
  });
});

it("suggests editable titles, descriptions and tags without auto-publishing",async()=>{
 const idea={title:"A compact kitchen",caption:"Smart storage",tags:"Kitchen,Home",style:"English"};
 const request=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(JSON.stringify({source:"CRM",ideas:{youtube:[idea]}})));
 try{
  form(publishing());
  fireEvent.click(screen.getByRole("checkbox",{name:/YouTube/}));
  fireEvent.click(await screen.findByRole("button",{name:"Use & edit"}));
  expect(screen.getByLabelText("Video title")).toHaveValue(idea.title);
  expect(screen.getByLabelText("Description")).toHaveValue("Smart storage\n\n#Kitchen #Home");
  fireEvent.change(screen.getByLabelText("Description"),{target:{value:"My own words"}});
  expect(screen.getByLabelText("Description")).toHaveValue("My own words");
  expect(request).toHaveBeenCalledTimes(1);
 }finally{request.mockRestore();}
});
