import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

/** Letterhead contact lines, shared by the on-screen preview and the print page. */
export const OFFER_ADDRESS =
  "1st Floor, Pratibha Tower, Moti Vihar, Sector-41, Haryana 122003";
export const OFFER_WEBSITE = "www.interiorhomeexpert.com";

/** Shared letterhead for preview and A4 output. */
export function OfferLetterhead({ scale = "sm" }: { scale?: "sm" | "lg" }) {
  return (
    <header className={`offer-letterhead offer-letterhead-${scale}`}>
      <img
        src={LOGO_URL}
        alt={BRAND_NAME}
        className="offer-logo"
      />
      <div className="offer-contact">
        <p className="offer-company">{BRAND_NAME}</p>
        <p>{OFFER_ADDRESS}</p>
        <p className="offer-website">{OFFER_WEBSITE}</p>
      </div>
    </header>
  );
}

/** Format stored plain text without changing editable employment terms. */
function OfferLetterBody({ body }: { body: string }) {
  const blocks = body.trim().split(/\n\s*\n/);
  return (
    <div className="offer-body">
      <div className="offer-title"><span>Human Resources</span><h1>Offer of Employment</h1></div>
      {blocks.map((block, index) => {
        const lines = block.split("\n");
        const first = lines[0] ?? "";
        if (first === "INTERIOR HOME EXPERT") {
          return <p className="offer-date" key={index}>Date: {lines.slice(1).join(" ")}</p>;
        }
        if (first.startsWith("Address:") && block.includes(OFFER_WEBSITE)) return null;
        if (/^\s*Component\s+Annual \(INR\)/.test(first)) {
          return (
            <table className="offer-compensation" key={index}>
              <thead><tr><th scope="col">Component</th><th scope="col">Annual (INR)</th></tr></thead>
              <tbody>{lines.slice(1).filter((line) => line.trim()).map((line, row) => {
                const match = line.trim().match(/^(.*?)\s{2,}([\d,.-]+)$/);
                if (!match) return <tr key={row}><td colSpan={2}>{line}</td></tr>;
                return <tr key={row} className={match[1] === "Total CTC" ? "offer-total" : undefined}><td>{match[1]}</td><td>{match[2]}</td></tr>;
              })}</tbody>
            </table>
          );
        }
        if (/^\d+\.\s/.test(first) || first === "Acknowledgement & Acceptance") {
          return <section className="offer-clause" key={index}><h2>{first}</h2><p>{lines.slice(1).join("\n")}</p></section>;
        }
        if (first.startsWith("Signature:") && lines.some((line) => line.startsWith("Date:"))) {
          return <div className="offer-signatures" key={index}>{lines.map((line, n) => <p key={n}>{line}</p>)}</div>;
        }
        return <p key={index} className={first.startsWith("Dear ") || block === "Interior Home Expert" ? "offer-salutation" : first.startsWith("Note:") ? "offer-note" : undefined}>{block}</p>;
      })}
    </div>
  );
}

export function OfferLetterDocument({ body, preview = false }: { body: string; preview?: boolean }) {
  return (
    <article className={`offer-document ${preview ? "offer-preview" : "offer-print"}`}>
      <OfferLetterhead scale={preview ? "sm" : "lg"} />
      <OfferLetterBody body={body} />
      <footer className="offer-footer"><span>{BRAND_NAME}</span><span>{OFFER_WEBSITE}</span></footer>
    </article>
  );
}
