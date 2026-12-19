import {ComposerTools} from "./Growth";
import {CopyIdeas} from "./CopyIdeas";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { socialPublishingApi, type SocialPublishing, type SocialQueueInput } from "@/lib/crm/social";
import { ALL_PLATFORMS, EMPTY_DRAFT, platformState, postChoices, tagList, type PostDraft, type PostFile } from "./post-formats";
import { formatName, mediaList, platformName } from "./publish-text";

const field = "grid gap-1 text-sm font-medium";
const select = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const VISIBILITY = [["public", "Public"], ["unlisted", "Unlisted"], ["private", "Private"]] as const;

/** Publish now or Schedule publishing, with the date and time when scheduled. `name` keeps each group of radios apart. */
function WhenFields({ name, legend, later, runAt, onChange }: { name: string; legend: string; later: boolean; runAt: string; onChange: (next: { later?: boolean; runAt?: string }) => void }) {
  return (
    <fieldset className="grid gap-2 text-sm">
      <legend className="font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <label className="flex items-center gap-2 font-normal"><input type="radio" name={name} checked={!later} onChange={() => onChange({ later: false })} />Publish now</label>
        <label className="flex items-center gap-2 font-normal"><input type="radio" name={name} checked={later} onChange={() => onChange({ later: true })} />Schedule publishing</label>
      </div>
      {later ? <Input type="datetime-local" aria-label={`${legend}: date and time to publish`} value={runAt} onChange={(e) => onChange({ runAt: e.target.value })} /> : <span className="text-xs text-muted-foreground">Goes out within a minute.</span>}
      {later && <span className="text-xs text-muted-foreground">The CRM publishes it by itself at this time, also when nobody is signed in.</span>}
    </fieldset>
  );
}

/** One platform's own post: format, files, title, text, hashtags, settings and its own time. */
function PlatformFields({ taskId,data, files, platform, draft, blocked, onChange }: {taskId:string; data: SocialPublishing; files: PostFile[]; platform: string; draft: PostDraft; blocked: string | null; onChange: (next: Partial<PostDraft>) => void }) {
  const c = postChoices(data, files, platform, draft);
  const youtube = platform === "youtube";
  return (
    <fieldset className="grid gap-3 rounded-lg border p-3" aria-label={`${platformName(platform)} post`}>
      <legend className="px-1 text-sm font-semibold">{platformName(platform)}</legend>
      {!!data.channels?.some(r=>r.platform===platform)&&<label className={field}>Publish to<select className={select} value={draft.account??data.channels.find(r=>r.platform===platform)?.id} onChange={e=>onChange({account:e.target.value,playlist:""})}>{data.channels.filter(r=>r.platform===platform).map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label>}
      {blocked && <p role="status" className="rounded-md border border-dashed p-2 text-xs">{blocked} You can prepare the post here; publishing to {platformName(platform)} opens once this is sorted.</p>}
      <label className={field}>
        Content format
        <select className={select} value={c.format} onChange={(e) => onChange({ format: e.target.value })}>
          {c.formats.map((name) => <option key={name} value={name}>{formatName(name)}</option>)}
        </select>
        {c.format === "short" && <span className="text-xs font-normal text-muted-foreground">Vertical or square, up to 3 minutes. YouTube itself decides whether it is shown as a Short.</span>}
        {c.format === "text" && <span className="text-xs font-normal text-muted-foreground">Only the text below is posted, without a file.</span>}
      </label>
      {youtube && <details><summary>Category, audience and playlist</summary><div className="grid gap-2 py-2">
      <label className={field}>Category<select className={select} value={draft.category??""} onChange={e=>onChange({category:e.target.value})}><option value="">Channel default</option><option value="26">How-to &amp; Style</option><option value="27">Education</option><option value="22">People &amp; Blogs</option><option value="24">Entertainment</option><option value="28">Science &amp; Technology</option></select></label>
      
      <label><input type="checkbox" checked={draft.kids??false} onChange={e=>onChange({kids:e.target.checked})}/> Made for kids</label></div></details>}
      {c.format==="story" && <p>Stories use the image or video only. Clear captions and tags first.</p>}
      {c.format !== "text" && (
        <label className={field}>
          {c.many ? "First file" : "File to post"}
          <select className={select} value={c.fileId} disabled={c.mainChoices.length === 0} onChange={(e) => onChange({ fileId: e.target.value })}>
            {c.mainChoices.length === 0 && <option value="">No usable file</option>}
            {c.mainChoices.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
          </select>
          <span className="text-xs font-normal text-muted-foreground">{formatName(c.format)} on {platformName(platform)} takes {mediaList(c.mainTypes)} files.</span>
        </label>
      )}
      {c.many && c.fileId && (
        <fieldset className="grid gap-1 text-sm">
          <legend className="font-medium">More files in the same post</legend>
          {c.extraChoices.length === 0 && <span className="text-xs text-muted-foreground">This task has no second file of a usable type.</span>}
          {c.extraChoices.map((file) => (
            <label key={file.id} className="flex items-center gap-2 font-normal">
              <input type="checkbox" checked={c.extraIds.includes(file.id)} disabled={!c.extraIds.includes(file.id) && c.extraIds.length >= 9} onChange={(e) => onChange({ extraIds: e.target.checked ? [...c.extraIds, file.id] : c.extraIds.filter((id) => id !== file.id) })} />
              <span className="min-w-0 truncate">{file.name}</span>
            </label>
          ))}
          <span className="text-xs text-muted-foreground">Two to ten files in one post, in the order you tick them.</span>
        </fieldset>
      )}
      {c.thumbChoices.length > 0 && (
        <label className={field}>
          {platform === "instagram" ? "Cover image" : "Thumbnail"}
          <select className={select} value={c.thumbId} onChange={(e) => onChange({ thumbId: e.target.value })}>
            <option value="">None</option>
            {c.thumbChoices.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
          </select>
          {youtube && <span className="text-xs font-normal text-muted-foreground">YouTube accepts a custom thumbnail only on a verified channel.</span>}
        </label>
      )}
      {youtube && (
        <>
          <label className={field}>
            Video title
            <Input value={draft.title} maxLength={100} placeholder="Leave empty to use the task title" onChange={(e) => onChange({ title: e.target.value })} />
          </label>
          <label className={field}>
            Who can see it
            <select className={select} value={draft.visibility} onChange={(e) => onChange({ visibility: e.target.value })}>
              {VISIBILITY.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        </>
      )}
      {c.format!=="story"&&<><CopyIdeas id={taskId} platform={platform} draft={draft} change={onChange}/><ComposerTools draft={draft} change={onChange} account={youtube?(draft.account??data.channels?.find(r=>r.platform===platform)?.id??""):""}/></>}
      <label className={field}>
        {youtube ? "Description" : "Caption / text"}
        <Textarea value={draft.caption} maxLength={2200} onChange={(e) => onChange({ caption: e.target.value })} />
        {c.format === "text" && !draft.caption.trim() && <span className="text-xs font-normal text-destructive">A text post needs its text.</span>}
      </label>
      <label className={field}>
        {youtube ? "Tags" : "Hashtags"}
        <Input value={draft.tags} maxLength={480} placeholder="interiordesign, modular kitchen" onChange={(e) => onChange({ tags: e.target.value })} />
        <span className="text-xs font-normal text-muted-foreground">Separate with commas. {youtube ? "YouTube saves them as video tags." : `${platformName(platform)} gets them as hashtags after the caption.`}</span>
      </label>
      <WhenFields name={`post-when-${platform}`} legend={`When on ${platformName(platform)}`} later={draft.later} runAt={draft.runAt} onChange={onChange} />
    </fieldset>
  );
}

/**
 * Always shown on approved work: every platform with its own connection status, its own format, text, hashtags, settings
 * and time. Only a platform that cannot be sent to right now is held back; the others go out on their own.
 */
export function PostComposer({ taskId, files, data, onQueued,stage }: {stage?:(item:SocialQueueInput)=>void; taskId: string; files: PostFile[]; data: SocialPublishing; onQueued: () => Promise<void> }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PostDraft>>({});
  // The time chosen before a platform is ticked; each platform starts from it and can then be given its own.
  const [later, setLater] = useState(!!stage);
  const [runAt, setRunAt] = useState("");

  const draftOf = (name: string) => drafts[name] ?? { ...EMPTY_DRAFT, later, runAt };
  const choices = picked.map((name) => {
    const draft = draftOf(name);
    const c = postChoices(data, files, name, draft);
    const blocked = platformState(data, name).blocked;
    const ready = c.ready && (c.format!=="story"||(!draft.caption.trim()&&!draft.tags.trim())) && !(c.format === "text" && !draft.caption.trim()) && (!draft.later || draft.runAt !== "");
    return { name, draft, c, blocked, ready };
  });
  const sendable = choices.filter((choice) => !choice.blocked);
  const ready = sendable.length > 0 && sendable.every((choice) => choice.ready);
  const scheduled = sendable.filter((choice) => choice.draft.later).length;

  const queue = useMutation({
    // One request per platform: a platform that is refused never holds back the others.
    mutationFn: async () => {
      const failed: string[] = [];
      const sent: string[] = [];
      for (const { name, draft, c } of sendable) {
        const input: SocialQueueInput = { id: taskId, platform: name, account:draft.account??data.channels?.find(r=>r.platform===name)?.id, format: c.format, caption: draft.caption.trim() };
        if (c.fileId) input.fileId = c.fileId;
        if (c.extraIds.length) input.extraFileIds = c.extraIds;
        if (c.thumbId) input.thumbnailFileId = c.thumbId;
        if (name === "youtube") { input.youtube={category:draft.category||undefined,playlist:draft.playlist?.trim()||undefined,kids:draft.kids??false}; input.visibility = draft.visibility; if (draft.title.trim()) input.title = draft.title.trim(); }
        const tags = tagList(draft.tags);
        if (tags.length) input.tags = tags;
        if (draft.later && draft.runAt) input.runAt = new Date(draft.runAt).toISOString();
        if(stage){stage(input);sent.push(name);continue;}
        try { await socialPublishingApi.queue(input); sent.push(name); }
        catch (error) { failed.push(`${platformName(name)}: ${error instanceof Error ? error.message : "refused"}`); }
      }
      return { sent, failed };
    },
    onSuccess: async ({ sent, failed }) => {
      await onQueued();
      for (const message of failed) toast.error(message);
      if (sent.length) {
        toast.success(stage?"Prepared. Schedule the batch below.":sent.map((name) => `${platformName(name)}: ${draftOf(name).later ? "scheduled" : "publishing now"}`).join(" · "));
        // A platform that went out leaves the form; one that was refused keeps what was typed.
        setPicked((list) => list.filter((name) => !sent.includes(name)));
        setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([name]) => !sent.includes(name))));
      }
    },
    onError: (error) => toast.error(error.message),
  });

  const action = scheduled === 0 ? "Publish now" : scheduled === sendable.length ? "Schedule publishing" : "Publish and schedule";
  return (
    <form className="grid gap-3 rounded-lg border p-3" aria-label="New post" onSubmit={(e) => { e.preventDefault(); queue.mutate(); }}>
      <fieldset className="grid gap-2 text-sm">
        <legend className="font-medium">Post to</legend>
        <ul className="grid gap-2" aria-label="Platforms">
          {ALL_PLATFORMS.map((name) => {
            const state = platformState(data, name);
            return (
              <li key={name} className="grid gap-1 rounded-md border p-2">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={picked.includes(name)} onChange={(e) => { setPicked(e.target.checked ? [...picked, name] : picked.filter((item) => item !== name)); if (e.target.checked) setDrafts((all) => ({ ...all, [name]: all[name] ?? { ...EMPTY_DRAFT, later, runAt } })); }} />
                  {platformName(name)}
                  <span className={state.blocked ? "font-normal text-muted-foreground" : "font-normal text-primary"}>· {state.status}</span>
                </label>
                {state.blocked && <span className="text-xs text-muted-foreground">{state.blocked}</span>}
              </li>
            );
          })}
        </ul>
        <span className="text-xs text-muted-foreground">Tick one or several. Each platform has its own text and time, and is sent and tracked on its own.</span>
      </fieldset>
      {picked.length === 0 && <WhenFields name="post-when" legend="When" later={later} runAt={runAt} onChange={(next) => { if (next.later !== undefined) setLater(next.later); if (next.runAt !== undefined) setRunAt(next.runAt); }} />}
      {choices.map(({ name, draft, blocked }) => (
        <PlatformFields taskId={taskId} key={name} data={data} files={files} platform={name} draft={draft} blocked={blocked} onChange={(next) => setDrafts((all) => ({ ...all, [name]: { ...draftOf(name), ...next } }))} />
      ))}
      {picked.length === 0 && <p className="text-xs text-muted-foreground">Tick a platform above, then publish.</p>}
      {picked.length > 0 && sendable.length === 0 && <p role="status" className="text-xs text-muted-foreground">None of the ticked platforms can be published to right now. Their reasons are shown above.</p>}
      {sendable.length > 0 && sendable.length < choices.length && <p role="status" className="text-xs text-muted-foreground">Goes to {sendable.map((choice) => platformName(choice.name)).join(", ")}. {choices.filter((choice) => choice.blocked).map((choice) => platformName(choice.name)).join(", ")} is left out for now.</p>}
      <div>
        <Button type="submit" disabled={queue.isPending || !ready|| (!!stage&&scheduled!==sendable.length)}>{stage?"Add scheduled posts to batch":queue.isPending ? "Queueing…" : picked.length === 0 ? (later ? "Schedule publishing" : "Publish now") : action}</Button>
      </div>
    </form>
  );
}
