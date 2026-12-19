import { createFileRoute, Link } from "@tanstack/react-router";

import { LegalPage, LegalSection, Out } from "@/components/legal/LegalPage";
import { BRAND_NAME, CONTACT_EMAIL } from "@/lib/brand";

const TITLE = "Privacy Policy — Interior Home Expert CRM";
const DESCRIPTION =
  "How Interior Home Expert CRM collects, uses, stores and protects information, including data received through Google OAuth and YouTube API Services.";

export const Route = createFileRoute("/privacy-policy")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "/privacy-policy" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: "/privacy-policy" }],
  }),
  component: PrivacyPolicyPage,
});

function PrivacyPolicyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={
        <>
          <p>
            {BRAND_NAME} CRM (the "CRM") is the internal business system of {BRAND_NAME} ("we", "us"). Our staff use
            it to manage enquiries, quotations, projects, payments, HR records and the company's social media work.
            Customers and vendors we invite can sign in to see their own projects and documents.
          </p>
          <p>
            This policy explains what information the CRM handles, how we use it, where it is stored, how long we keep
            it and how access can be withdrawn. It also explains how the CRM uses Google OAuth and YouTube API
            Services.
          </p>
        </>
      }
    >
      <LegalSection title="1. Information we collect">
        <ul>
          <li>
            <strong>Account details:</strong> name, email address, phone number, role and designation of each person
            who is given an account. Passwords are never stored in readable form.
          </li>
          <li>
            <strong>Business records:</strong> enquiries and leads (name, contact details, property and requirement
            details), quotations, projects, payment records and receipts, vendor details, and employee HR records.
          </li>
          <li>
            <strong>Files:</strong> documents, images and videos that staff, customers or vendors upload.
          </li>
          <li>
            <strong>Sign-in and activity records:</strong> a sign-in cookie, and a log of important actions (who
            changed or deleted what, and when).
          </li>
          <li>
            <strong>Google and YouTube data:</strong> only when an administrator connects the company's YouTube
            channel, as described in the next section.
          </li>
        </ul>
        <p>
          The CRM does not offer "Sign in with Google". People sign in with an email address and a password issued by
          our administrator.
        </p>
      </LegalSection>

      <LegalSection title="2. Google OAuth and YouTube API Services">
        <p>
          The CRM uses YouTube API Services so that our social media team can publish the company's own videos to the
          company's own YouTube channel and see how they perform. By using this feature you also agree to be bound by
          the <Out href="https://www.youtube.com/t/terms">YouTube Terms of Service</Out>. Google's handling of your
          data is described in the <Out href="https://www.google.com/policies/privacy">Google Privacy Policy</Out>.
        </p>
        <p>
          Only our Super Admin can connect a channel. They are sent to Google's own consent screen, choose the Google
          account and approve the access. The CRM never sees or stores the Google password. The CRM asks for these
          permissions only:
        </p>
        <ul>
          <li>
            <strong>Upload videos</strong> (<code>youtube.upload</code>) — to upload videos, with their title,
            description, tags, visibility and thumbnail, that our team has prepared and approved in the CRM.
          </li>
          <li>
            <strong>Manage playlists and comments</strong> (<code>youtube.force-ssl</code>) allows an authorised manager to choose a playlist, add uploaded videos, read public comments and post replies.
          </li>
          <li>
            <strong>View the YouTube account</strong> (<code>youtube.readonly</code>) — to show which channel is
            connected and to read the channel's video list and public figures (subscribers, views, likes, comments).
          </li>
          <li>
            <strong>View YouTube Analytics reports</strong> (<code>yt-analytics.readonly</code>) — to read view and
            share counts for the channel's videos for our internal reports.
          </li>
        </ul>
        <p>Through these permissions the CRM receives and stores:</p>
        <ul>
          <li>the channel's name and channel ID;</li>
          <li>the access and refresh tokens Google issues, which let the CRM act for the channel;</li>
          <li>the ID and link of each video the CRM uploads;</li>
          <li>counts for the channel and its videos: subscribers, views, likes, comments and shares.</li>
        </ul>
      </LegalSection>

      <LegalSection title="3. How we use information">
        <ul>
          <li>To run our business: respond to enquiries, prepare quotations, deliver projects, record payments and manage our team.</li>
          <li>To sign people in and show each person only what their role allows.</li>
          <li>To send service emails such as account invitations, password resets, quotations and receipts.</li>
          <li>To keep the CRM secure and to keep a record of important changes.</li>
        </ul>
        <p>
          <strong>Google and YouTube data is used only for the features described in section 2:</strong> uploading
          our approved videos, adding them to playlists, reading and replying to public comments, showing the connected channel's name, and showing performance
          figures to our own staff. We do not use it for advertising, we do not sell it, we do not use it to build
          profiles of people, and we do not use it to develop or train artificial intelligence or machine learning
          models. Our staff do not read this data except the figures shown in reports, available playlists and public comments, when needed for security or to
          fix a problem, or when the law requires it.
        </p>
        <p>
          The CRM's use and transfer to any other app of information received from Google APIs will adhere to the{" "}
          <Out href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </Out>
          , including the Limited Use requirements.
        </p>
      </LegalSection>

      <LegalSection title="4. Sharing">
        <p>We do not sell personal information. Information leaves the CRM only in these cases:</p>
        <ul>
          <li>
            <strong>Our hosting provider</strong>, which runs the server, database and file storage for us.
          </li>
          <li>
            <strong>Our email provider</strong>, which delivers the service emails the CRM sends.
          </li>
          <li>
            <strong>Google / YouTube</strong>, when our team publishes a video, uses playlists, reads comments, replies or reads channel figures.
          </li>
          <li>
            Connected Meta and Google Ads accounts receive campaign settings and media for advertising. The CRM reads campaign performance and available lead forms. Meta also processes scheduled posts and public comment replies.
          </li>
          <li>
            If optional AI writing is enabled, the public caption points entered by staff go through the Lovable AI gateway to the configured model. The CRM does not send the video, platform account data or private task instructions for these suggestions.
            We also load fonts from Google Fonts, so your browser contacts Google when a page opens.
          </li>
          <li>
            <strong>Meta (Facebook and Instagram)</strong>, when our team publishes to the company's own pages
            connected in the same way.
          </li>
          <li>When the law, a court or a government authority requires it.</li>
        </ul>
        <p>Google and YouTube data is not shared with anyone else.</p>
      </LegalSection>

      <LegalSection title="5. Storage and security">
        <ul>
          <li>Records are kept in our own database and file storage with our hosting provider.</li>
          <li>The CRM is served over an encrypted (HTTPS) connection.</li>
          <li>
            Google access and refresh tokens are encrypted (AES-256-GCM) before they are saved. The encryption key is
            kept separately from the database. Tokens are used only on the server and are never sent to a browser.
          </li>
          <li>Passwords are stored only as salted hashes.</li>
          <li>Access is limited by role, and only the Super Admin can connect or disconnect a channel.</li>
          <li>Important actions are recorded in an audit log.</li>
        </ul>
        <p>
          No system can be guaranteed completely secure. If you believe an account has been misused, contact us at
          once.
        </p>
      </LegalSection>

      <LegalSection title="6. Retention">
        <ul>
          <li>
            <strong>Google tokens and channel connection:</strong> kept only while the channel stays connected, and
            deleted from the CRM as soon as it is disconnected.
          </li>
          <li>
            <strong>YouTube figures:</strong> refreshed from YouTube while the channel is connected. Figures already
            saved in our internal reports are deleted on request (see section 7).
          </li>
          <li>
            <strong>Sign-in sessions:</strong> a session ends after 8 hours or when you sign out.
          </li>
          <li>
            <strong>Business records:</strong> kept for as long as we need them to serve our customers, run the
            business and meet legal, tax and accounting duties.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="7. Revoking access and deleting data">
        <p>Access to the YouTube channel can be withdrawn at any time, in either of two ways:</p>
        <ul>
          <li>
            <strong>In the CRM:</strong> the Super Admin opens Social Media, goes to the connected accounts and chooses
            Disconnect for YouTube. The CRM deletes the stored tokens and connection, and asks Google to revoke the
            access.
          </li>
          <li>
            <strong>At Google:</strong> open your{" "}
            <Out href="https://security.google.com/settings/security/permissions">Google security settings</Out> and
            remove the CRM's access.
          </li>
        </ul>
        <p>
          After access is withdrawn, the CRM can no longer upload to the channel or read its figures. To have saved
          YouTube figures or any other personal information deleted, write to us at{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. We will act on a valid request within 30 days,
          except where the law requires us to keep a record.
        </p>
      </LegalSection>

      <LegalSection title="8. Cookies">
        <p>
          The CRM sets one strictly necessary cookie when you sign in. It keeps you signed in, cannot be read by
          scripts in the page, and expires after 8 hours. The CRM sets no advertising cookies.
        </p>
      </LegalSection>

      <LegalSection title="9. Your choices">
        <p>
          You may ask us what information we hold about you, ask us to correct it, or ask us to delete it, by writing
          to the address below. Employees can also update many of their own details inside the CRM.
        </p>
      </LegalSection>

      <LegalSection title="10. Children">
        <p>The CRM is a business tool. It is not intended for children, and we do not knowingly give accounts to them.</p>
      </LegalSection>

      <LegalSection title="11. Changes to this policy">
        <p>
          We may update this policy when the CRM or the law changes. The date at the top shows the latest version. If
          we change how Google or YouTube data is used, we will update this page before the change takes effect.
        </p>
      </LegalSection>

      <LegalSection title="12. Contact">
        <p>
          Questions about this policy or about your information: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          See also our <Link to="/terms-of-service">Terms of Service</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
