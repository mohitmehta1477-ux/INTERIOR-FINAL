# CP PLUS biometric PHP bridge

This bridge is for `public_html/bio` on `bio.interiorhomeexpert.com`. It forwards unknown device requests to the fixed Node endpoint `https://crm.interiorhomeexpert.com/api/public/biometric/bridge`. The original path is an HMAC-signed diagnostic field, not a CRM route. CRM login pages, application pages and other APIs are never exposed by this bridge.

## 1. Private PHP configuration

Create a strong random secret of at least 32 characters in a password manager. Do not paste it into chat or GitHub.

Create `/home/YOUR_HOSTING_USER/private/bio-bridge-config.php` by copying `config.example.php`. Put the generated secret in `shared_secret`. This location is outside `public_html`; the bridge refuses to run if its configuration is inside the public web directory.

Leave the PHP `allowed_ips` array empty. Source networks are managed without redeployment in **Super Admin → Biometric Capture**. The optional PHP array is only an additional static restriction if ever needed.

## 2. Upload the public bridge files

Upload only these files into `public_html/bio`:

- `index.php`
- `.htaccess`

Do not upload the completed private configuration there. PHP 8.1+ with the cURL extension is required. The `.htaccess` routes every path to `index.php`, disables directory listing and prevents direct file serving.

The bridge allows GET, POST and PUT, limits each source IP to 120 requests per minute, each body to 64 KB and each request URI to 1900 bytes. It preserves the original method, path, raw query string and body. Only Content-Type, Accept and User-Agent are forwarded from incoming headers; cookies, authorization tokens and other headers are not forwarded. Request/response data is not written to PHP logs.

## 3. Seed the editable office network

Back up the database and re-import the updated `deploy/hostinger/mysql/biometric-capture-schema.sql` in phpMyAdmin. This adds no table and does not replace existing capture rows. Its `INSERT IGNORE` seeds this editable setting only when it does not already exist:

- Initial source network: `182.69.182.68/32`
- Production attendance: disabled

Re-importing never overwrites a later Super Admin edit. If the setting already exists, confirm its current value on the Biometric Capture page instead of replacing it manually.

## 4. Configure and redeploy Node.js

Set these private Hostinger Node.js application variables:

```text
BIOMETRIC_CAPTURE=on
BIOMETRIC_BRIDGE_SECRET=<the same private random value>
BIOMETRIC_HOST=bio.interiorhomeexpert.com
```

Keep every existing MySQL variable unchanged. Redeploy from GitHub with `npm run build:hostinger`, Output directory `.output`, and Entry file `scripts/hostinger/start.mjs`.

The bridge sends an HMAC-SHA256 signature rather than transmitting the secret. The signature covers the timestamp, original method/path/query, device source IP and exact request body. Node requires a timestamp within five minutes and rejects repeated signatures. PHP and Node therefore need correct server clocks.

After deployment, open **Super Admin → Biometric Capture**. Confirm `182.69.182.68/32` appears in **Allowed source IPs / CIDR ranges**. Edit and save the list there whenever the office network changes; it applies to the next request. Clear the list to allow other networks while retaining signed bridge authentication. Production attendance and device-specific authentication have no enable control and remain disabled until real protocol security is verified.

## 5. Test after deployment

Run these commands from the office network using public IP `182.69.182.68`, or temporarily adjust the Super Admin whitelist for the testing computer:

```bash
curl -i -X POST "http://bio.interiorhomeexpert.com/api/public/biometric/test" -d "capture-test=1"
curl -i "http://bio.interiorhomeexpert.com/login?device-check=1"
```

Both should return `200 OK` and body `OK`, without an HTTPS redirect. The second request must not display a login page: `/login?device-check=1` is stored only as capture diagnostics. Check `https://crm.interiorhomeexpert.com` separately; its HTTPS and functionality remain unchanged.

Delete only the identified test rows in phpMyAdmin after confirming them. Do not delete real device captures.

## 6. CP PLUS machine settings

- DNS: **Yes**
- Server Name: `bio.interiorhomeexpert.com`
- Server IP: **blank**
- Server Port: `80`
- Net Mode: **Internet**

Keep **Force HTTPS disabled only for bio.interiorhomeexpert.com**; do not change the CRM domain's HTTPS setting. Save/restart the device communication service if required, then make one real enrolled-fingerprint punch. Wait two to three minutes and inspect Super Admin → Biometric Capture.

No attendance is calculated, no device is claimed online and no protocol is assumed until real requests have been reviewed. Device-specific authentication will be added only if the captured/documented protocol supports it securely; the bridge's HMAC authenticates the PHP-to-Node hop, not the physical CP PLUS device.

## Operational notes

- `403`: the configured source-network whitelist rejected the source.
- `429`: a rate limit was reached; `413`: body over 64 KB; `414`: request URI over 1900 bytes.
- `502`: Node was unavailable or rejected authentication. Check that both secrets match and clocks are correct; never disclose the secret.
- `503`: private PHP configuration/cURL may be missing, or Node could not read its security setting.
- Binary bodies are never stored: only size and SHA-256 are recorded. Secret-looking values, template-named fields and long template-like blobs are redacted before storage.
