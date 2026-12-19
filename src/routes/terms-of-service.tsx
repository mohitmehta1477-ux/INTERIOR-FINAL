import { createFileRoute, Link } from "@tanstack/react-router";

import { LegalPage, LegalSection, Out } from "@/components/legal/LegalPage";
import { BRAND_NAME, CONTACT_EMAIL } from "@/lib/brand";

const TITLE = "Terms of Service — Interior Home Expert CRM";
const DESCRIPTION =
  "The terms for using Interior Home Expert CRM, including accounts, acceptable use and the connected Google and YouTube services.";

export const Route = createFileRoute("/terms-of-service")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "/terms-of-service" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: "/terms-of-service" }],
  }),
  component: TermsOfServicePage,
});

function TermsOfServicePage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={
        <p>
          These terms apply to everyone who uses {BRAND_NAME} CRM (the "CRM"), the business system operated by{" "}
          {BRAND_NAME} ("we", "us"). By signing in or using the CRM you agree to these terms and to our{" "}
          <Link to="/privacy-policy" className="text-primary underline underline-offset-4">
            Privacy Policy
          </Link>
          . If you do not agree, do not use the CRM.
        </p>
      }
    >
      <LegalSection title="1. The service">
        <p>
          The CRM is used by our staff to manage enquiries, quotations, projects, payments, HR records and social
          media work. Customers and vendors we invite can use it to view their own projects, documents and payments.
          It is not a public sign-up service.
        </p>
      </LegalSection>

      <LegalSection title="2. Accounts">
        <ul>
          <li>Accounts are created by our administrator. You may use the CRM only with an account issued to you.</li>
          <li>Keep your password private and do not share your account. You are responsible for what is done with it.</li>
          <li>Tell us at once if you think someone else has used your account.</li>
          <li>We may change, suspend or close an account, for example when a person leaves the company or a project ends.</li>
        </ul>
      </LegalSection>

      <LegalSection title="3. Acceptable use">
        <p>You agree not to:</p>
        <ul>
          <li>use the CRM for anything unlawful, or for anything other than our business with you;</li>
          <li>view, copy or share information that your role does not entitle you to;</li>
          <li>upload harmful files, or content you have no right to use;</li>
          <li>try to get around security controls, test for weaknesses without our written permission, or disrupt the service;</li>
          <li>take customer, employee or company information out of the CRM except as your work requires.</li>
        </ul>
      </LegalSection>

      <LegalSection title="4. Google and YouTube services">
        <p>
          The CRM uses Google OAuth and YouTube API Services to publish the company's videos to the company's YouTube
          channel and to read that channel's performance figures. If you use these features you agree to be bound by
          the <Out href="https://www.youtube.com/t/terms">YouTube Terms of Service</Out>, and your data is also
          handled under the <Out href="https://www.google.com/policies/privacy">Google Privacy Policy</Out>.
        </p>
        <ul>
          <li>Only our Super Admin may connect or disconnect a channel, and only a channel the company owns or is authorised to manage.</li>
          <li>Anything published through the CRM must follow YouTube's rules, and you must have the right to publish it.</li>
          <li>
            Access can be withdrawn at any time by choosing Disconnect in the CRM or from your{" "}
            <Out href="https://security.google.com/settings/security/permissions">Google security settings</Out>.
          </li>
          <li>
            Our use of information received from Google APIs follows the{" "}
            <Out href="https://developers.google.com/terms/api-services-user-data-policy">
              Google API Services User Data Policy
            </Out>
            , including the Limited Use requirements. Details are in our <Link to="/privacy-policy">Privacy Policy</Link>.
          </li>
        </ul>
        <p>
          The same applies to the company's Facebook and Instagram pages: publishing to them is subject to Meta's own
          terms.
        </p>
      </LegalSection>

      <LegalSection title="5. Content and ownership">
        <p>
          The CRM, its design and its software belong to us or our licensors. Information and files you add remain
          yours or your employer's; you give us permission to store and process them so the CRM can work. Designs,
          quotations and documents we share with you through the CRM are for your project only.
        </p>
      </LegalSection>

      <LegalSection title="6. Quotations, payments and projects">
        <p>
          Quotations, payment schedules and receipts shown in the CRM are records of our dealings with you. The
          commercial terms of any project are those in the accepted quotation or written agreement between you and{" "}
          {BRAND_NAME}; if they differ from these terms, that agreement applies to the project.
        </p>
      </LegalSection>

      <LegalSection title="7. Availability">
        <p>
          We work to keep the CRM available but do not promise it will always be uninterrupted or free of errors. We
          may change or withdraw features, and may take the CRM offline for maintenance.
        </p>
      </LegalSection>

      <LegalSection title="8. Liability">
        <p>
          The CRM is provided "as is". To the extent the law allows, we are not liable for indirect or consequential
          loss arising from use of the CRM, or for the acts of third-party services such as Google, YouTube or Meta.
          Nothing in these terms limits liability that cannot be limited by law.
        </p>
      </LegalSection>

      <LegalSection title="9. Ending use">
        <p>
          You may stop using the CRM at any time. We may end or suspend access if these terms are broken. Our{" "}
          <Link to="/privacy-policy">Privacy Policy</Link> explains what happens to your information and how to ask
          for it to be deleted.
        </p>
      </LegalSection>

      <LegalSection title="10. Changes to these terms">
        <p>
          We may update these terms. The date at the top shows the latest version. Continuing to use the CRM after a
          change means you accept the updated terms.
        </p>
      </LegalSection>

      <LegalSection title="11. Governing law">
        <p>These terms are governed by the laws of India.</p>
      </LegalSection>

      <LegalSection title="12. Contact">
        <p>
          Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
