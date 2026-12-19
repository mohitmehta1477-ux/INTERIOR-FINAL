/** Plain-language wording for automatic posting, shared by the task dialog and the settings tab. */
export const PLATFORM_NAMES: Record<string, string> = { instagram: "Instagram", youtube: "YouTube", facebook: "Facebook" };

export const platformName = (platform: string) => PLATFORM_NAMES[platform] ?? platform;

const JOB_STATUS: Record<string, string> = {
  pending: "Scheduled to publish",
  sending: "Uploading",
  published: "Published",
  failed: "Failed",
  cancelled: "Cancelled",
  needs_check: "Needs a manual check",
};

/** A post being sent is "Uploading" until the file has left the CRM, then "Processing" while the platform prepares it. */
export const jobStatusLabel = (status: string, stage?: string | null) => (status === "sending" && stage === "processing" ? "Processing" : (JOB_STATUS[status] ?? status));

const FORMAT_NAMES: Record<string, string> = {
  video: "Regular video",
  short: "Short",
  image: "Image post",
  text: "Text post",
  reel: "Reel",
  multi_image: "Multi-image post",
  story: "Story",
  carousel: "Carousel",
};

export const formatName = (format: string) => FORMAT_NAMES[format] ?? format;

const REASONS: Record<string, string> = {
  auth: "The account's sign-in was rejected. Ask the Super Admin to press Reconnect in Social Media settings.",
  permission: "The account does not allow posting with these settings.",
  "rate-limit": "The platform is limiting posts right now.",
  media: "The platform could not use this file.",
  refused: "The platform refused the post.",
  network: "The platform could not be reached.",
  "outcome-unknown": "The result is unclear. Open the platform and check before doing anything else.",
  "task-not-ready": "The task was no longer approved when the post was due.",
  "account-missing": "This platform's account was disconnected.",
  "file-missing": "The chosen file is no longer on this task.",
  "credentials-unreadable": "The saved API settings could not be read. Ask the Super Admin to save them again.",
};

const LOG_OUTCOMES: Record<string, string> = { published: "Published", retry: "Did not go out, will try again in 15 minutes", failed: "Failed", needs_check: "Result unclear, needs a manual check" };

/** What one line of the publishing log says happened. */
export const logOutcomeText = (outcome: string) => LOG_OUTCOMES[outcome] ?? outcome;

export const failureText = (reason: string | null | undefined) => (reason ? (REASONS[reason] ?? "The post did not go out.") : "");

const MEDIA_NAMES: Record<string, string> = { "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WEBP", "application/pdf": "PDF", "video/mp4": "MP4" };

/** "JPG or MP4" for the file types a platform takes. */
export const mediaList = (types: string[]) => types.map((type) => MEDIA_NAMES[type] ?? type).join(" or ");

/** What the Super Admin reads after the provider sends the browser back from Connect. */
const CONNECT_RESULTS: Record<string, string> = {
  "signed-out": "You were signed out of the CRM during the sign-in. Sign in and press Connect again.",
  expired: "That sign-in ran out or was started in another browser. Press Connect again.",
  denied: "The sign-in was cancelled or a permission was not allowed. Press Connect again and allow every permission asked for.",
  failed: "The provider refused the sign-in. Check the app ID, the app secret and the return address, then press Connect again.",
  "no-refresh": "Google did not give lasting access. Press Connect again and allow every permission on Google's screen.",
  "no-accounts": "That sign-in manages no channel, Page or professional Instagram account. Sign in with the account that manages it.",
};

export const connectResultText = (result: string) => CONNECT_RESULTS[result] ?? "";
