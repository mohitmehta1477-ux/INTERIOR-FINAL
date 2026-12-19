# Social Media & Marketing module — spec (from Komal's flow image, 12 Dec 2026)

All data in Hostinger MySQL only (see deploy/hostinger/AGENTS.md). Follow existing Hostinger module patterns (session-verified, parameterized, transactional, allowlisted responses).

## 1. Hierarchy
Social Media Head -> Social Media Manager -> two work types: Marketing (campaigns, ads, promotions) and Social Media (content, reels, posts, channel management).
Shared team members (same people, both work types): Social Media Executive, Video Editor, Graphic Designer, Video Editor Intern, Graphic Design Intern.

## 2. Roles
- Head: strategy, final approval (optional), performance & reporting.
- Manager: assign work, timelines, targets, review/approve, upload/publish, team performance.
- Members: create videos/graphics per brief, submit on time, take revisions.

## 3. Task status lifecycle
Assigned -> In Progress -> Submitted -> Under Review -> (Revision Required -> back to In Progress) | Approved -> Scheduled/Published -> Completed.

## 4. Assign work — inputs
Work category (Marketing / Social Media), Assign to (one of 4 roles), Priority (Low/Medium/High/Urgent), Start date & Deadline, Target (e.g. 2 videos / 4 designs per day), Instructions (brief, references, format, platform), attachments.

## Flow
Manager creates task -> employee receives & starts (time tracking) -> creates work -> submits (file + notes) -> Manager reviews:
- Revision -> feedback to employee -> loop
- Approve -> Approved content
- Forward to Head (optional) -> Head Revision (loop) or Approve
Approved -> Marketing: deliver creative to team/client. Social Media: Manager clicks Upload, selects platform (YouTube / Instagram / Facebook) and Publish now or Schedule later (date & time). -> Task Completed (auto update timeline, logs, performance).
Note: real auto-posting to platforms needs each platform's API connection; v1 can record "published"/"scheduled" manually with link.

## 5. Timeline tracking per task
Assigned date/time, Start time, Submission time, Approval time, Publishing time, Deadline/Delay (auto computed).

## Performance score (weights)
Task completion rate 30%, On-time completion 25%, Work quality rating by Manager 25%, First-submission approval rate 10%, Target achievement (daily/weekly/monthly) 10%. Total 100%.

## Reports & dashboards
Task & team overview, Content calendar, Employee performance, Marketing report, Social media report (YouTube/Instagram/Facebook), Timeline & productivity, Approved/published content, Department summary (daily/weekly/monthly).

## Suggested tables
sm_tasks, sm_task_submissions (private files), sm_task_reviews, sm_task_events (timeline), sm_publications (platform, mode, scheduled_at, published_at, url), plus roles/designations for the 6 positions.
